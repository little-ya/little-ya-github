import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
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
}

const ADVISORY_LOCK_POOL_CONNECTION_LIMIT = 4;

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

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly lockPoolConfig: ReturnType<typeof poolConfigFromUrl>;
  private isDestroyed = false;
  private advisoryLockAdapterPromise?: Promise<
    Awaited<ReturnType<PrismaMariaDb['connect']>>
  >;

  constructor(config: ConfigService) {
    // 连接不使用 root，账号信息来自 .env 中的 DATABASE_URL
    const allowRemoteHost = isRemoteDatabaseHostAllowed(
      config.get<string>('DATABASE_ALLOW_REMOTE_HOST'),
    );
    const pool = poolConfigFromUrl(
      config.getOrThrow<string>('DATABASE_URL'),
      allowRemoteHost,
    );
    super({ adapter: new PrismaMariaDb(pool, { database: pool.database }) });
    this.lockPoolConfig = pool;
  }

  /**
   * 懒加载独立的 MySQL 命名锁连接池（与 Prisma 业务连接池物理隔离）：
   * - 避免外层持锁连接占满业务连接池；
   * - 支持释放锁失败或超时时直接 conn.destroy() 物理断连，确保 MySQL 立即释放会话级 GET_LOCK。
   */
  async getAdvisoryLockPool(): Promise<AdvisoryLockPool> {
    if (this.isDestroyed) {
      throw new ServiceUnavailableException('服务正在关闭，无法获取数据库连接');
    }
    if (!this.advisoryLockAdapterPromise) {
      const factory = new PrismaMariaDb(
        {
          ...this.lockPoolConfig,
          connectionLimit: ADVISORY_LOCK_POOL_CONNECTION_LIMIT,
        },
        { database: this.lockPoolConfig.database },
      );
      this.advisoryLockAdapterPromise = factory.connect().catch((err) => {
        this.advisoryLockAdapterPromise = undefined;
        throw err;
      });
    }
    const adapter = await this.advisoryLockAdapterPromise;
    if (this.isDestroyed) {
      throw new ServiceUnavailableException('服务正在关闭，无法获取数据库连接');
    }
    return adapter.underlyingDriver() as unknown as AdvisoryLockPool;
  }

  async onModuleDestroy(): Promise<void> {
    this.isDestroyed = true;
    const adapterPromise = this.advisoryLockAdapterPromise;
    this.advisoryLockAdapterPromise = undefined;
    if (adapterPromise) {
      try {
        const adapter = await adapterPromise;
        await adapter.dispose();
      } catch {
        // 忽略未建立成功的锁池清理异常，确保主连接池继续正常断开
      }
    }
    await this.$disconnect();
  }
}
