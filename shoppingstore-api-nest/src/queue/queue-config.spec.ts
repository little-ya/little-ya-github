import {
  buildOrderTimeoutJobId,
  DEFAULT_ORDER_CANCEL_TIMEOUT_MS,
  readQueueConfig,
} from './queue-config.js';

function makeConfig(values: Record<string, string | undefined>) {
  return {
    get: (key: string) => values[key],
  } as never;
}

describe('queue-config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('生成不含冒号的 BullMQ 合法 jobId', () => {
    const jobId = buildOrderTimeoutJobId('SO123456');
    expect(jobId).toBe('order-timeout__SO123456');
    expect(jobId).not.toContain(':');
  });

  it('未配置 REDIS_URL 时默认使用 memory 驱动与 30 分钟超时', () => {
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('QUEUE_DRIVER', '');
    const config = readQueueConfig(makeConfig({}));

    expect(config).toEqual({
      driver: 'memory',
      redisUrl: undefined,
      bullmqPrefix: 'shoppingstore',
      orderCancelTimeoutMs: DEFAULT_ORDER_CANCEL_TIMEOUT_MS,
    });
  });

  it('配置 REDIS_URL 时默认使用 bullmq 驱动并校验超时下限', () => {
    const config = readQueueConfig(
      makeConfig({
        REDIS_URL: 'redis://127.0.0.1:6379/1',
        BULLMQ_PREFIX: 'custom-prefix',
        ORDER_CANCEL_TIMEOUT_MS: '1500',
      }),
    );

    expect(config).toEqual({
      driver: 'bullmq',
      redisUrl: 'redis://127.0.0.1:6379/1',
      bullmqPrefix: 'custom-prefix',
      orderCancelTimeoutMs: 1500,
    });

    expect(() =>
      readQueueConfig(makeConfig({ QUEUE_DRIVER: 'bullmq', REDIS_URL: '' })),
    ).toThrow(/REDIS_URL/);
    expect(() =>
      readQueueConfig(makeConfig({ ORDER_CANCEL_TIMEOUT_MS: '50' })),
    ).toThrow(/ORDER_CANCEL_TIMEOUT_MS/);
  });
});
