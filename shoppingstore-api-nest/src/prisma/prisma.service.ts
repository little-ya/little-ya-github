import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.js';
import {
  isRemoteDatabaseHostAllowed,
  parseDatabaseUrl,
} from './database-url.js';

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
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
