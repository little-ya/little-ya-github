import { readCacheConfig, validateRedisUrl } from './cache-config.js';

function makeConfig(values: Record<string, string | undefined>) {
  return {
    get: (key: string) => values[key],
  } as never;
}

describe('cache-config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('未配置 REDIS_URL 时默认使用 memory 驱动与标准 TTL', () => {
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', '');
    const config = readCacheConfig(makeConfig({}));

    expect(config).toEqual({
      driver: 'memory',
      redisUrl: undefined,
      keyPrefix: 'shoppingstore:',
      productDetailTtlSeconds: 300,
      productDetailJitterSeconds: 30,
      productNullTtlSeconds: 30,
    });
  });

  it('配置 REDIS_URL 时默认启用 redis 驱动并支持自定义 TTL 与前缀', () => {
    const config = readCacheConfig(
      makeConfig({
        REDIS_URL: 'redis://127.0.0.1:6379/2',
        REDIS_KEY_PREFIX: 'demo:',
        PRODUCT_CACHE_TTL_SECONDS: '120',
        PRODUCT_CACHE_JITTER_SECONDS: '15',
        PRODUCT_NULL_CACHE_TTL_SECONDS: '20',
      }),
    );

    expect(config).toEqual({
      driver: 'redis',
      redisUrl: 'redis://127.0.0.1:6379/2',
      keyPrefix: 'demo:',
      productDetailTtlSeconds: 120,
      productDetailJitterSeconds: 15,
      productNullTtlSeconds: 20,
    });
  });

  it('拒绝非法协议、缺失 REDIS_URL 的 redis 驱动及非法 TTL', () => {
    expect(() => validateRedisUrl('http://127.0.0.1:6379')).toThrow(
      /redis:\/\//,
    );
    expect(() =>
      readCacheConfig(makeConfig({ CACHE_DRIVER: 'redis', REDIS_URL: '' })),
    ).toThrow(/REDIS_URL/);
    expect(() =>
      readCacheConfig(makeConfig({ CACHE_DRIVER: 'invalid' })),
    ).toThrow(/CACHE_DRIVER/);
    expect(() =>
      readCacheConfig(makeConfig({ PRODUCT_CACHE_TTL_SECONDS: '0' })),
    ).toThrow(/PRODUCT_CACHE_TTL_SECONDS/);
  });
});
