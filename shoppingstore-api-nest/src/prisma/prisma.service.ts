import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.js';
import { parseLocalDatabaseUrl } from './database-url.js';

function poolConfigFromUrl(databaseUrl: string) {
  const url = parseLocalDatabaseUrl(databaseUrl);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  return {
    host: url.hostname === '[::1]' ? '::1' : url.hostname,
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
    const pool = poolConfigFromUrl(config.getOrThrow<string>('DATABASE_URL'));
    super({ adapter: new PrismaMariaDb(pool, { database: pool.database }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
