import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      DATABASE_ALLOW_REMOTE_HOST: 'false',
      STORAGE_DRIVER: 'local',
      S3_ENDPOINT: '',
      S3_BUCKET: '',
      REDIS_URL: '',
      CACHE_DRIVER: 'memory',
      QUEUE_DRIVER: 'memory',
    },
  },
});
