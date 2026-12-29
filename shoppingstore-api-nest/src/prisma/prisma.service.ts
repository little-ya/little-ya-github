import net, { type Socket } from 'node:net';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import mysql2, {
  type Pool as Mysql2Pool,
  type PoolConnection as Mysql2PoolConnection,
  type PoolOptions as Mysql2PoolOptions,
} from 'mysql2/promise';
import { PrismaClient } from '../generated/prisma/client.js';
import {
  isRemoteDatabaseHostAllowed,
  parseDatabaseUrl,
} from './database-url.js';

export interface AdvisoryLockConnection {
  query<T = unknown>(sql: string, values?: unknown[]): Promise<T>;
  release(): Promise<void> | void;
  destroy(): void;
}

export interface AdvisoryLockPool {
  getConnection(): Promise<AdvisoryLockConnection>;
  end(): Promise<void>;
}

// 业务主连接池驱动层网络超时：
// - socketTimeout 10s 保障挂起的 SQL / COMMIT / ROLLBACK 必然在有界时间内由底层 TCP 断连终止，
//   避免 Prisma 事务因数据库网络黑洞永久挂死并长期占用上层命名锁槽位；
// - idleTimeout 5s (< socketTimeout) + minimumIdle 0 确保空闲连接在触发 socketTimeout 前即被连接池优雅回收，
//   避免空闲连接误触 ER_SOCKET_TIMEOUT 导致连接池抖动。
export const APP_POOL_CONNECT_TIMEOUT_MS = 2_000;
export const APP_POOL_ACQUIRE_TIMEOUT_MS = 5_000;
export const APP_POOL_SOCKET_TIMEOUT_MS = 10_000;
export const APP_POOL_IDLE_TIMEOUT_SECONDS = 5;

export const ADVISORY_LOCK_POOL_CONNECTION_LIMIT = 4;
// 严格小于 connectionLimit，确保 mysql2 启动空闲回收定时器并实际执行 idleTimeout
export const ADVISORY_LOCK_POOL_MAX_IDLE = 2;
export const ADVISORY_LOCK_CONNECT_TIMEOUT_MS = 2_000;
export const ADVISORY_LOCK_IDLE_TIMEOUT_MS = 30_000;
// 停机排空超时必须大于业务主池 socketTimeout（10s），
// 确保在途持锁写事务提交/回滚或被主池 TCP 超时熔断后才释放命名锁，杜绝滚动发布期间互斥失效
export const ADVISORY_LOCK_POOL_DRAIN_TIMEOUT_MS = 12_000;
export const ADVISORY_LOCK_POOL_END_TIMEOUT_MS = 3_000;
export const ADVISORY_LOCK_POOL_SOCKET_CLOSE_GRACE_MS = 100;

export interface AdvisoryLockPoolLifecycleOptions {
  drainTimeoutMs?: number;
  endTimeoutMs?: number;
  socketCloseGraceMs?: number;
}

interface Mysql2InternalConnection {
  stream?: Socket;
  _fatalError?: unknown;
  on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  once?: (event: string, listener: (...args: unknown[]) => void) => unknown;
}

export function poolConfigFromUrl(
  databaseUrl: string,
  allowRemoteHost: boolean,
) {
  const url = parseDatabaseUrl(databaseUrl, { allowRemoteHost });
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const host =
    url.hostname.startsWith('[') && url.hostname.endsWith(']')
      ? url.hostname.slice(1, -1)
      : url.hostname;
  return {
    host,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    // MySQL 8+ 默认 caching_sha2_password：未配置 SSL 时首次 TCP 连接需向服务端取 RSA 公钥
    allowPublicKeyRetrieval: true,
  };
}

export type BasePoolConfig = ReturnType<typeof poolConfigFromUrl>;

export function buildAppPoolConfig(base: BasePoolConfig) {
  return {
    ...base,
    connectTimeout: APP_POOL_CONNECT_TIMEOUT_MS,
    acquireTimeout: APP_POOL_ACQUIRE_TIMEOUT_MS,
    socketTimeout: APP_POOL_SOCKET_TIMEOUT_MS,
    minimumIdle: 0,
    idleTimeout: APP_POOL_IDLE_TIMEOUT_SECONDS,
  };
}

export function buildAdvisoryLockPoolConfig(
  base: BasePoolConfig,
): Mysql2PoolOptions {
  return {
    host: base.host,
    port: base.port,
    user: base.user,
    password: base.password,
    database: base.database,
    allowPublicKeyRetrieval: base.allowPublicKeyRetrieval,
    connectionLimit: ADVISORY_LOCK_POOL_CONNECTION_LIMIT,
    connectTimeout: ADVISORY_LOCK_CONNECT_TIMEOUT_MS,
    waitForConnections: true,
    maxIdle: ADVISORY_LOCK_POOL_MAX_IDLE,
    idleTimeout: ADVISORY_LOCK_IDLE_TIMEOUT_MS,
    enableKeepAlive: true,
  };
}

function getMysql2RawConnection(
  poolConn: Mysql2PoolConnection,
): Mysql2InternalConnection | undefined {
  return (poolConn as unknown as { connection?: Mysql2InternalConnection })
    .connection;
}

function attachErrorGuardOnce(
  guarded: WeakSet<object>,
  rawConn: Mysql2InternalConnection | undefined,
): void {
  if (!rawConn || guarded.has(rawConn)) {
    return;
  }
  guarded.add(rawConn);
  // 每条物理连接仅挂一次兜底 error 监听，避免复用累积监听器，
  // 并防止 MySQL 主动发 ERR 包后再次触发 socket error 导致未捕获异常崩溃
  rawConn.on?.('error', () => undefined);
  rawConn.stream?.on?.('error', () => undefined);
}

function forceDestroyMysql2Connection(
  poolConn: Mysql2PoolConnection,
  rawConn: Mysql2InternalConnection | undefined,
  guarded: WeakSet<object>,
  reason: string,
): void {
  attachErrorGuardOnce(guarded, rawConn);
  if (rawConn?.stream) {
    // 1. 若 socket 尚未销毁，先直接发送 TCP RST（或未建连时 destroy），在半关闭前切断本地与对端会话；
    if (!rawConn.stream.destroyed) {
      hardDestroySocket(rawConn.stream);
    }
    // 2. 即使对端先发 FIN 经 socket.end 拦截已同步置 stream.destroyed=true，
    //    只要 BaseConnection 尚未进入 fatalError，仍须触发 _handleNetworkError -> _notifyError，
    //    确保在途 poolConn.query() 立刻 reject 而不会在 poolConn.destroy() 置 _closing=true 后永久挂起
    if (!rawConn._fatalError) {
      rawConn.stream.emit('error', new Error(reason));
    }
  }
  poolConn.destroy();
}

function hardDestroySocket(socket: Socket): void {
  if (socket.destroyed) {
    return;
  }
  // 已建连或处于 FIN_WAIT_2 半关闭态时优先使用 resetAndDestroy 发送 TCP RST，
  // 立即终止对端与本地会话；握手未完成（connecting）或已关闭态则直接 destroy() 避免挂等 connect
  if (
    !socket.connecting &&
    socket.readyState !== 'closed' &&
    typeof socket.resetAndDestroy === 'function'
  ) {
    try {
      socket.resetAndDestroy();
      return;
    } catch {
      // 回退至普通 destroy()
    }
  }
  socket.destroy();
}

async function waitForSocketsClosedOrForceDestroy(
  liveSockets: Set<Socket>,
  closedSockets: WeakSet<Socket>,
  graceMs: number,
  forceImmediately = false,
): Promise<void> {
  const openStreams: Socket[] = [];
  for (const socket of liveSockets) {
    if (!closedSockets.has(socket)) {
      openStreams.push(socket);
    }
  }
  if (openStreams.length === 0) {
    liveSockets.clear();
    return;
  }

  await new Promise<void>((resolve) => {
    let remaining = openStreams.length;
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      for (const stream of openStreams) {
        stream.off('close', onClose);
      }
      resolve();
    };
    const onClose = () => {
      remaining -= 1;
      if (remaining <= 0) {
        finish();
      }
    };
    const timer = setTimeout(finish, graceMs);
    timer.unref();
    for (const stream of openStreams) {
      if (closedSockets.has(stream)) {
        onClose();
      } else {
        stream.once('close', onClose);
        if (forceImmediately) {
          hardDestroySocket(stream);
        }
      }
    }
  });

  for (const socket of liveSockets) {
    // 无参强拆避免在已关闭/握手失败连接上重复触发 EventEmitter error 事件
    hardDestroySocket(socket);
  }
  liveSockets.clear();
}

/**
 * 基于 mysql2 创建独立的命名锁连接池：
 * - 纯懒建连且跳过任何能力探测查询；
 * - 不设全局 TCP 空闲超时，持锁执行业务写期间绝不提前放锁；
 * - 通过官方 stream 工厂从 net.Socket 创建时刻起全生命周期跟踪所有连接（覆盖握手、活跃、空闲回收、停机），
 *   对半关闭 socket.end() 直接转为 resetAndDestroy()/destroy() 避免进入 FIN_WAIT_2 泄漏，彻底杜绝空闲回收及握手停机时的 TCP 泄漏；
 * - destroy() 直接从池摘除连接并带错同步销毁底层 net.Socket，零辅助 KILL 连接且使在途 query Promise 立即 reject；
 * - end() 先拒收新取锁请求并有界排空活跃持锁连接，等待在途业务事务提交/回滚后再关闭锁池与残余 socket。
 */
export function createMysql2AdvisoryLockPool(
  config: Mysql2PoolOptions,
  lifecycleOptions?: AdvisoryLockPoolLifecycleOptions,
): AdvisoryLockPool {
  const drainTimeoutMs =
    lifecycleOptions?.drainTimeoutMs ?? ADVISORY_LOCK_POOL_DRAIN_TIMEOUT_MS;
  const endTimeoutMs =
    lifecycleOptions?.endTimeoutMs ?? ADVISORY_LOCK_POOL_END_TIMEOUT_MS;
  const socketCloseGraceMs =
    lifecycleOptions?.socketCloseGraceMs ??
    ADVISORY_LOCK_POOL_SOCKET_CLOSE_GRACE_MS;

  const activeConnections = new Set<AdvisoryLockConnection>();
  const liveSockets = new Set<Socket>();
  const establishedSockets = new WeakSet<Socket>();
  const closedSockets = new WeakSet<Socket>();
  const errorGuardedConnections = new WeakSet<object>();
  let ended = false;
  let endTask: Promise<void> | undefined;
  let onActiveDrained: (() => void) | undefined;

  const notifyDrainIfEmpty = () => {
    if (activeConnections.size === 0 && onActiveDrained) {
      const resolve = onActiveDrained;
      onActiveDrained = undefined;
      resolve();
    }
  };

  const host = config.host ?? '127.0.0.1';
  const port = config.port ?? 3306;
  const enableKeepAlive = config.enableKeepAlive !== false;
  const keepAliveInitialDelay = config.keepAliveInitialDelay ?? 0;

  const createTrackedSocket = (): Socket => {
    if (ended) {
      const closedSocket = new net.Socket();
      liveSockets.add(closedSocket);
      closedSocket.on('error', () => undefined);
      closedSocket.once('close', () => {
        closedSockets.add(closedSocket);
        liveSockets.delete(closedSocket);
      });
      queueMicrotask(() => {
        if (!closedSocket.destroyed) {
          closedSocket.destroy();
        }
      });
      return closedSocket;
    }

    const socket = net.connect(port, host);
    socket.setNoDelay(true);
    if (enableKeepAlive) {
      socket.on('connect', () => {
        socket.setKeepAlive(true, keepAliveInitialDelay);
      });
    }

    liveSockets.add(socket);
    socket.on('error', () => undefined);
    socket.once('close', () => {
      closedSockets.add(socket);
      liveSockets.delete(socket);
    });

    // mysql2 客户端仅在 BaseConnection.close()（含空闲回收与异常关连）中调用 stream.end()；
    // 若先发 FIN 进入 FIN_WAIT_2，对端不回 FIN 时连后续 resetAndDestroy 也无法发 RST（macOS/BSD 协议栈），
    // 因此直接将 stream.end() 转为 hardDestroySocket()（已建连即发 TCP RST），彻底杜绝空闲回收连接泄漏
    socket.end = (() => {
      hardDestroySocket(socket);
      return socket;
    }) as Socket['end'];

    return socket;
  };

  const pool: Mysql2Pool = mysql2.createPool({
    ...config,
    stream: createTrackedSocket,
  });

  pool.on('connection', (rawPoolConn: unknown) => {
    const rawConn = rawPoolConn as Mysql2InternalConnection;
    attachErrorGuardOnce(errorGuardedConnections, rawConn);
    if (rawConn.stream) {
      establishedSockets.add(rawConn.stream);
    }
  });

  const waitForActiveConnectionsDrained = async (): Promise<boolean> => {
    if (activeConnections.size === 0) {
      return true;
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (drained: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (onActiveDrained === handleDrained) {
          onActiveDrained = undefined;
        }
        resolve(drained);
      };
      const handleDrained = () => finish(true);
      onActiveDrained = handleDrained;
      const timer = setTimeout(() => finish(false), drainTimeoutMs);
      timer.unref();
      if (activeConnections.size === 0) {
        finish(true);
      }
    });
  };

  return {
    async getConnection(): Promise<AdvisoryLockConnection> {
      if (ended) {
        throw new Error('Advisory lock pool is closed');
      }
      const poolConn = await pool.getConnection();
      const rawConn = getMysql2RawConnection(poolConn);
      if (ended) {
        forceDestroyMysql2Connection(
          poolConn,
          rawConn,
          errorGuardedConnections,
          'Advisory lock pool is closed',
        );
        throw new Error('Advisory lock pool is closed');
      }
      attachErrorGuardOnce(errorGuardedConnections, rawConn);

      let closedOrReleased = false;

      const wrapped: AdvisoryLockConnection = {
        async query<T = unknown>(sql: string, values?: unknown[]): Promise<T> {
          const [rows] = await poolConn.query(sql, values);
          return rows as T;
        },
        release(): void {
          if (closedOrReleased) {
            return;
          }
          closedOrReleased = true;
          activeConnections.delete(wrapped);
          if (ended) {
            forceDestroyMysql2Connection(
              poolConn,
              rawConn,
              errorGuardedConnections,
              'Advisory lock pool is closed',
            );
            notifyDrainIfEmpty();
            return;
          }
          poolConn.release();
          notifyDrainIfEmpty();
        },
        destroy(): void {
          if (closedOrReleased) {
            return;
          }
          closedOrReleased = true;
          activeConnections.delete(wrapped);
          forceDestroyMysql2Connection(
            poolConn,
            rawConn,
            errorGuardedConnections,
            'Advisory lock connection destroyed',
          );
          notifyDrainIfEmpty();
        },
      };

      activeConnections.add(wrapped);
      return wrapped;
    },

    end(): Promise<void> {
      if (endTask) {
        return endTask;
      }

      ended = true;
      endTask = (async () => {
        // 1. 先拒收新取锁请求，有界排空仍在途的持锁连接，等待业务事务提交或回滚后再释放锁池
        const drained = await waitForActiveConnectionsDrained();
        const forcedActiveCount = activeConnections.size;
        if (!drained && forcedActiveCount > 0) {
          for (const conn of activeConnections) {
            try {
              conn.destroy();
            } catch {
              // 忽略单条连接销毁异常，确保其余连接与池继续关闭
            }
          }
          activeConnections.clear();
        }

        // 2. 循环终止所有尚未完成握手的 socket（含排空期间由 _connectionQueue 连续唤醒生成的占位 socket）
        //    并等待其真正触发 close 事件（以 closedSockets 为准，不依赖同步置位的 socket.closed）从连接池摘除，
        //    避免 pool.end() 将 COM_QUIT 排在挂起握手之后报错退出
        const attemptedPendingSockets = new WeakSet<Socket>();
        while (true) {
          const pendingHandshakeSockets = new Set<Socket>();
          for (const socket of liveSockets) {
            if (
              !establishedSockets.has(socket) &&
              !closedSockets.has(socket) &&
              !attemptedPendingSockets.has(socket)
            ) {
              attemptedPendingSockets.add(socket);
              pendingHandshakeSockets.add(socket);
            }
          }
          if (pendingHandshakeSockets.size === 0) {
            break;
          }
          await waitForSocketsClosedOrForceDestroy(
            pendingHandshakeSockets,
            closedSockets,
            socketCloseGraceMs,
            true,
          );
        }

        // 3. 关闭连接池并在短宽限后强拆所有残余 socket（含 COM_QUIT 黑洞空闲连接）
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const endPromise = pool.end();
        // 防止超时后 pool.end() 延迟 reject 触发 unhandledRejection
        endPromise.catch(() => undefined);
        try {
          await Promise.race([
            endPromise,
            new Promise<never>((_, reject) => {
              timeoutHandle = setTimeout(() => {
                reject(
                  new Error(
                    `Advisory lock pool end timed out after ${endTimeoutMs}ms`,
                  ),
                );
              }, endTimeoutMs);
              timeoutHandle.unref();
            }),
          ]);
        } finally {
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
          }
          if (liveSockets.size > 0) {
            await waitForSocketsClosedOrForceDestroy(
              liveSockets,
              closedSockets,
              socketCloseGraceMs,
            );
          }
        }

        if (!drained && forcedActiveCount > 0) {
          throw new Error(
            `Advisory lock pool drain timed out after ${drainTimeoutMs}ms; force-destroyed ${forcedActiveCount} active connection(s)`,
          );
        }
      })();

      return endTask;
    },
  };
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly basePoolConfig: BasePoolConfig;
  private isDestroyed = false;
  private advisoryLockPool?: AdvisoryLockPool;

  constructor(config: ConfigService) {
    // 连接不使用 root，账号信息来自 .env 中的 DATABASE_URL
    const allowRemoteHost = isRemoteDatabaseHostAllowed(
      config.get<string>('DATABASE_ALLOW_REMOTE_HOST'),
    );
    const basePool = poolConfigFromUrl(
      config.getOrThrow<string>('DATABASE_URL'),
      allowRemoteHost,
    );
    const appPool = buildAppPoolConfig(basePool);
    super({ adapter: new PrismaMariaDb(appPool, { database: appPool.database }) });
    this.basePoolConfig = basePool;
  }

  /**
   * 懒加载独立的 mysql2 命名锁连接池（与 Prisma 业务连接池物理隔离）：
   * - 同步建池跳过能力探测，不阻塞首次锁请求与优雅关闭；
   * - destroy() 直接同步销毁底层 TCP socket，不新建辅助 KILL 连接，杜绝连接泄漏与 1094 崩溃。
   */
  getAdvisoryLockPool(): Promise<AdvisoryLockPool> {
    if (this.isDestroyed) {
      return Promise.reject(
        new ServiceUnavailableException('服务正在关闭，无法获取数据库连接'),
      );
    }
    if (!this.advisoryLockPool) {
      this.advisoryLockPool = createMysql2AdvisoryLockPool(
        buildAdvisoryLockPoolConfig(this.basePoolConfig),
      );
    }
    return Promise.resolve(this.advisoryLockPool);
  }

  async onModuleDestroy(): Promise<void> {
    this.isDestroyed = true;
    const lockPool = this.advisoryLockPool;
    this.advisoryLockPool = undefined;
    if (lockPool) {
      try {
        await lockPool.end();
      } catch (disposeError) {
        this.logger.error(
          `Failed to close advisory lock pool during shutdown: ${
            disposeError instanceof Error
              ? disposeError.message
              : String(disposeError)
          }`,
        );
      }
    }
    await this.$disconnect();
  }
}
