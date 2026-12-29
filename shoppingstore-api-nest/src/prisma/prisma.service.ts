import type { Socket } from 'node:net';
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
export const ADVISORY_LOCK_POOL_END_TIMEOUT_MS = 3_000;
export const ADVISORY_LOCK_POOL_SOCKET_CLOSE_GRACE_MS = 100;

interface Mysql2InternalConnection {
  stream?: Socket;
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
  poolConn.destroy();
  // 传入非 ECONNRESET 错误销毁底层 TCP socket：
  // 既立刻终止半关闭/黑洞 TCP 连接，又触发 BaseConnection._handleNetworkError -> _notifyError，
  // 使仍在途的 poolConn.query() Promise 立即 reject 而不会永久挂起
  if (rawConn?.stream && !rawConn.stream.destroyed) {
    rawConn.stream.destroy(new Error(reason));
  }
}

async function waitForSocketsClosedOrForceDestroy(
  liveRawConnections: Set<Mysql2InternalConnection>,
  graceMs: number,
): Promise<void> {
  const openStreams: Socket[] = [];
  for (const rawConn of liveRawConnections) {
    if (rawConn.stream && !rawConn.stream.destroyed) {
      openStreams.push(rawConn.stream);
    }
  }
  if (openStreams.length === 0) {
    liveRawConnections.clear();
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
      if (stream.destroyed) {
        onClose();
      } else {
        stream.once('close', onClose);
      }
    }
  });

  for (const rawConn of liveRawConnections) {
    if (rawConn.stream && !rawConn.stream.destroyed) {
      rawConn.stream.destroy(new Error('Advisory lock pool ended'));
    }
  }
  liveRawConnections.clear();
}

/**
 * 基于 mysql2 创建独立的命名锁连接池：
 * - 纯懒建连且跳过任何能力探测查询；
 * - 不设全局 TCP 空闲超时，持锁执行业务写期间绝不提前放锁；
 * - destroy() 直接从池摘除连接并带错同步销毁底层 net.Socket，彻底规避 mariadb@3.5.4
 *   在途查询 destroy() 新建辅助 KILL 连接导致挂死泄漏及 1094 未捕获拒绝崩溃的问题，
 *   并确保在途 query Promise 立即 reject；
 * - end() 强拆活跃连接并在 COM_QUIT 宽限后兜底销毁残余空闲 socket，避免停机 FD 泄漏。
 */
export function createMysql2AdvisoryLockPool(
  config: Mysql2PoolOptions,
): AdvisoryLockPool {
  const pool: Mysql2Pool = mysql2.createPool(config);
  const activeConnections = new Set<AdvisoryLockConnection>();
  const liveRawConnections = new Set<Mysql2InternalConnection>();
  const errorGuardedConnections = new WeakSet<object>();
  let ended = false;

  pool.on('connection', (rawPoolConn: unknown) => {
    const rawConn = rawPoolConn as Mysql2InternalConnection;
    liveRawConnections.add(rawConn);
    attachErrorGuardOnce(errorGuardedConnections, rawConn);
    const untrack = () => {
      liveRawConnections.delete(rawConn);
    };
    rawConn.once?.('end', untrack);
    rawConn.stream?.once?.('close', untrack);
  });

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
      if (rawConn) {
        liveRawConnections.add(rawConn);
        attachErrorGuardOnce(errorGuardedConnections, rawConn);
      }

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
            return;
          }
          poolConn.release();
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
        },
      };

      activeConnections.add(wrapped);
      return wrapped;
    },

    async end(): Promise<void> {
      ended = true;
      // 停机时先直接强拆仍在途的锁连接，避免 pool.end() 等待挂起连接卡死优雅关闭
      for (const conn of activeConnections) {
        try {
          conn.destroy();
        } catch {
          // 忽略单条连接销毁异常，确保其余连接与池继续关闭
        }
      }
      activeConnections.clear();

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
                  `Advisory lock pool end timed out after ${ADVISORY_LOCK_POOL_END_TIMEOUT_MS}ms`,
                ),
              );
            }, ADVISORY_LOCK_POOL_END_TIMEOUT_MS);
            timeoutHandle.unref();
          }),
        ]);
      } finally {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
        }
        // mysql2 pool.end() 发送 COM_QUIT 后立刻 resolve 且不关闭底层 socket；
        // 短等待服务端正常断连后强拆残余 socket，防止黑洞场景下空闲 FD 泄漏
        if (liveRawConnections.size > 0) {
          await waitForSocketsClosedOrForceDestroy(
            liveRawConnections,
            ADVISORY_LOCK_POOL_SOCKET_CLOSE_GRACE_MS,
          );
        }
      }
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
