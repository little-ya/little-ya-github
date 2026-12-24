import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readCacheConfig, type CacheConfig } from './cache-config.js';
import {
  CACHE_CONFIG,
  CACHE_SERVICE,
  type CacheService,
} from './cache.interface.js';
import {
  InMemoryCacheService,
  NoopCacheService,
} from './in-memory-cache.service.js';
import { ProductDetailCacheService } from './product-detail-cache.service.js';
import { RedisCacheService } from './redis-cache.service.js';

@Global()
@Module({
  providers: [
    {
      provide: CACHE_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): CacheConfig =>
        readCacheConfig(configService),
    },
    {
      provide: CACHE_SERVICE,
      inject: [CACHE_CONFIG],
      useFactory: (cacheConfig: CacheConfig): CacheService => {
        if (cacheConfig.driver === 'redis' && cacheConfig.redisUrl) {
          return new RedisCacheService(
            cacheConfig.redisUrl,
            cacheConfig.keyPrefix,
          );
        }
        if (cacheConfig.driver === 'noop') {
          return new NoopCacheService();
        }
        return new InMemoryCacheService();
      },
    },
    ProductDetailCacheService,
  ],
  exports: [CACHE_CONFIG, CACHE_SERVICE, ProductDetailCacheService],
})
export class CacheModule {}
