import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      REDIS_URL: '',
      CACHE_DRIVER: 'memory',
      QUEUE_DRIVER: 'memory',
    },
  },
});
