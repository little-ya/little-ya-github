import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(currentDir, '..');
const targetPath = path.join(projectRoot, '.env.docker');

if (existsSync(targetPath)) {
  console.log(`[docker:init] 已存在 ${targetPath}，保留现有本地私有配置。`);
  process.exit(0);
}

const content = [
  '# 由 scripts/init-docker-env.mjs 自动生成的本机开发/演示专用私有配置（已被 .gitignore 忽略）',
  '# 如需重建凭据，请先执行 docker compose --env-file .env.docker down -v 再删除本文件重新生成。',
  '',
  'DOCKER_API_PORT=3002',
  'DOCKER_MYSQL_PORT=3307',
  'DOCKER_REDIS_PORT=6380',
  'DOCKER_MINIO_API_PORT=9000',
  'DOCKER_MINIO_CONSOLE_PORT=9001',
  'DOCKER_LOG_LEVEL=info',
  '',
  `DOCKER_MYSQL_ROOT_PASSWORD=${randomBytes(18).toString('hex')}`,
  'DOCKER_MYSQL_DATABASE=shopping_store',
  'DOCKER_MYSQL_USER=nest_app',
  `DOCKER_MYSQL_PASSWORD=${randomBytes(18).toString('hex')}`,
  '',
  `DOCKER_JWT_SECRET=${randomBytes(32).toString('hex')}`,
  'DOCKER_JWT_EXPIRES_IN=24h',
  '',
  'DOCKER_MINIO_ROOT_USER=minioadmin',
  `DOCKER_MINIO_ROOT_PASSWORD=${randomBytes(18).toString('hex')}`,
  'DOCKER_S3_BUCKET=shoppingstore',
  'DOCKER_S3_REGION=us-east-1',
  '',
  'DOCKER_ORDER_CANCEL_TIMEOUT_MS=1800000',
  '',
].join('\n');

writeFileSync(targetPath, content, { encoding: 'utf8', mode: 0o600 });
console.log(
  `[docker:init] 已生成本机私有配置 ${targetPath}（权限 0600，不提交到 Git）。`,
);
