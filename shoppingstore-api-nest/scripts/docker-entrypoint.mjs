import { buildMysqlDatabaseUrl } from '../dist/prisma/database-url.js';

// 容器内若未显式传入 DATABASE_URL，则从原始 DB_* 分量经 URL 百分号编码后构造，
// 确保包含 #、%23、@、: 等字符的密码在 MySQL 与 Prisma 之间严格一致。
if (!process.env.DATABASE_URL?.trim() && process.env.DB_HOST?.trim()) {
  process.env.DATABASE_URL = buildMysqlDatabaseUrl({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || '3306',
    user: process.env.DB_USER ?? '',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? '',
  });
}

await import('../dist/main.js');
