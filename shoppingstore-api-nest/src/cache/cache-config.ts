import type { ConfigService } from '@nestjs/config';

export type CacheDriver = 'redis' | 'memory' | 'noop';

export interface CacheConfig {
  driver: CacheDriver;
  redisUrl?: string;
  keyPrefix: string;
  productDetailTtlSeconds: number;
  productDetailJitterSeconds: number;
  productNullTtlSeconds: number;
}

const VALID_DRIVERS = new Set<CacheDriver>(['redis', 'memory', 'noop']);

function parseNonNegativeInt(
  raw: string | undefined,
  fallback: number,
  name: string,
  minValue: number,
): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minValue) {
    throw new Error(`${name} 必须为大于等于 ${minValue} 的整数`);
  }
  return parsed;
}

export function validateRedisUrl(raw: string, envName = 'REDIS_URL'): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${envName} 格式无效，请使用 redis:// 或 rediss:// 连接串`);
  }
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error(`${envName} 协议仅支持 redis:// 或 rediss://`);
  }
  if (!parsed.hostname) {
    throw new Error(`${envName} 缺少主机地址`);
  }
  return trimmed;
}

export function readCacheConfig(config?: ConfigService): CacheConfig {
  const rawDriver = (
    config?.get<string>('CACHE_DRIVER') ?? process.env.CACHE_DRIVER
  )
    ?.trim()
    .toLowerCase();

  let driver: CacheDriver;
  let redisUrl: string | undefined;

  if (rawDriver) {
    if (!VALID_DRIVERS.has(rawDriver as CacheDriver)) {
      throw new Error('CACHE_DRIVER 仅支持 redis、memory 或 noop');
    }
    driver = rawDriver as CacheDriver;
    if (driver === 'redis') {
      const rawRedisUrl = (
        config?.get<string>('REDIS_URL') ?? process.env.REDIS_URL
      )?.trim();
      if (!rawRedisUrl) {
        throw new Error('CACHE_DRIVER=redis 需要配置有效的 REDIS_URL');
      }
      redisUrl = validateRedisUrl(rawRedisUrl);
    }
  } else {
    const rawRedisUrl = (
      config?.get<string>('REDIS_URL') ?? process.env.REDIS_URL
    )?.trim();
    redisUrl = rawRedisUrl ? validateRedisUrl(rawRedisUrl) : undefined;
    driver = redisUrl ? 'redis' : 'memory';
  }

  const keyPrefix =
    (
      config?.get<string>('REDIS_KEY_PREFIX') ?? process.env.REDIS_KEY_PREFIX
    )?.trim() || 'shoppingstore:';

  const productDetailTtlSeconds = parseNonNegativeInt(
    config?.get<string>('PRODUCT_CACHE_TTL_SECONDS') ??
      process.env.PRODUCT_CACHE_TTL_SECONDS,
    300,
    'PRODUCT_CACHE_TTL_SECONDS',
    1,
  );
  const productDetailJitterSeconds = parseNonNegativeInt(
    config?.get<string>('PRODUCT_CACHE_JITTER_SECONDS') ??
      process.env.PRODUCT_CACHE_JITTER_SECONDS,
    30,
    'PRODUCT_CACHE_JITTER_SECONDS',
    0,
  );
  const productNullTtlSeconds = parseNonNegativeInt(
    config?.get<string>('PRODUCT_NULL_CACHE_TTL_SECONDS') ??
      process.env.PRODUCT_NULL_CACHE_TTL_SECONDS,
    30,
    'PRODUCT_NULL_CACHE_TTL_SECONDS',
    1,
  );

  return {
    driver,
    redisUrl,
    keyPrefix,
    productDetailTtlSeconds,
    productDetailJitterSeconds,
    productNullTtlSeconds,
  };
}
