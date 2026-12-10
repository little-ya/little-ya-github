// Prisma 7 不再自动加载 .env，需要显式引入 dotenv
import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { parseLocalDatabaseUrl } from './src/prisma/database-url.js';

const databaseUrl = process.env['DATABASE_URL'];

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url:
      databaseUrl === undefined
        ? undefined
        : parseLocalDatabaseUrl(databaseUrl).href,
  },
});
