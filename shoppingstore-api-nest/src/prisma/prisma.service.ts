import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import mariadb from 'mariadb';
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
export const ADVISORY_LOCK_CONNECT_TIMEOUT_MS = 2_000;
export const ADVISORY_LOCK_ACQUIRE_TIMEOUT_MS = 3_000;
export const ADVISORY_LOCK_IDLE_TIMEOUT_SECONDS = 30;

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

export function buildAdvisoryLockPoolConfig(base: BasePoolConfig) {
  return {
    ...base,
    connectionLimit: ADVISORY_LOCK_POOL_CONNECTION_LIMIT,
    connectTimeout: ADVISORY_LOCK_CONNECT_TIMEOUT_MS,
    acquireTimeout: ADVISORY_LOCK_ACQUIRE_TIMEOUT_MS,
    minimumIdle: 0,
    idleTimeout: ADVISORY_LOCK_IDLE_TIMEOUT_SECONDS,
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
   * 懒加载独立的原生 MariaDB 命名锁连接池（与 Prisma 业务连接池物理隔离）：
   * - 直接使用 mariadb.createPool 同步建池，跳过 PrismaMariaDb.connect() 的 SELECT VERSION() 能力探测，
   *   避免首次建池因探测挂起阻塞全部锁请求与服务优雅关闭；
   * - 不设 mariadb 全局 TCP 空闲 socketTimeout，避免持锁执行业务写期间被误杀提前释放命名锁
   *   （GET_LOCK / RELEASE_LOCK 挂起由 AdvisoryLockService 应用层超时 + conn.destroy() 兜底）；
   * - 支持释放锁失败或超时时直接 conn.destroy() 物理断连，确保 MySQL 立即释放会话级 GET_LOCK。
   */
  getAdvisoryLockPool(): Promise<AdvisoryLockPool> {
    if (this.isDestroyed) {
      return Promise.reject(
        new ServiceUnavailableException('服务正在关闭，无法获取数据库连接'),
      );
    }
    if (!this.advisoryLockPool) {
      this.advisoryLockPool = mariadb.createPool(
        buildAdvisoryLockPoolConfig(this.basePoolConfig),
      ) as unknown as AdvisoryLockPool;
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
