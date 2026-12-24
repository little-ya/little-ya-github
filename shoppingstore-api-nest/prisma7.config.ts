// Prisma 7 不再自动加载 .env，需要显式引入 dotenv
import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import {
  isRemoteDatabaseHostAllowed,
  parseDatabaseUrl,
} from './src/prisma/database-url.js';

const databaseUrl = process.env['DATABASE_URL'];
const allowRemoteHost = isRemoteDatabaseHostAllowed(
  process.env['DATABASE_ALLOW_REMOTE_HOST'],
);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url:
      databaseUrl === undefined
        ? undefined
        : parseDatabaseUrl(databaseUrl, { allowRemoteHost }).href,
  },
});
