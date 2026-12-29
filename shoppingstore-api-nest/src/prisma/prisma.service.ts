import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.js';
import {
  isRemoteDatabaseHostAllowed,
  parseDatabaseUrl,
} from './database-url.js';

// 业务主连接池驱动层网络超时：
// - socketTimeout 10s 保障挂起的 SQL / COMMIT / ROLLBACK 必然在有界时间内由底层 TCP 断连终止；
// - idleTimeout 5s (< socketTimeout) + minimumIdle 0 确保空闲连接在触发 socketTimeout 前即被连接池优雅回收，
//   避免空闲连接误触 ER_SOCKET_TIMEOUT 导致连接池抖动。
export const APP_POOL_CONNECT_TIMEOUT_MS = 2_000;
export const APP_POOL_ACQUIRE_TIMEOUT_MS = 5_000;
export const APP_POOL_SOCKET_TIMEOUT_MS = 10_000;
export const APP_POOL_IDLE_TIMEOUT_SECONDS = 5;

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

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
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
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
