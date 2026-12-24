import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { CacheService } from './cache.interface.js';

const DEL_MANY_CHUNK_SIZE = 500;

export class RedisCacheService implements CacheService, OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly client: Redis;
  private readonly ownsClient: boolean;

  constructor(
    redisUrlOrClient: string | Redis,
    private readonly keyPrefix: string,
  ) {
    if (typeof redisUrlOrClient === 'string') {
      this.ownsClient = true;
      this.client = new Redis(redisUrlOrClient, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2_000,
        commandTimeout: 1_500,
        enableOfflineQueue: false,
        retryStrategy: (times) => Math.min(times * 200, 3_000),
      });
    } else {
      this.ownsClient = false;
      this.client = redisUrlOrClient;
    }

    this.client.on('error', (error: Error) => {
      this.logger.warn(`Redis 缓存连接异常（已降级回源 DB）: ${error.message}`);
    });
  }

  getClient(): Redis {
    return this.client;
  }

  formatKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async get(key: string): Promise<string | null> {
    try {
      return await this.client.get(this.formatKey(key));
    } catch (error) {
      this.logger.warn(
        `Redis 读取失败 (${key}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      await this.del(key);
      return;
    }
    try {
      await this.client.set(
        this.formatKey(key),
        value,
        'EX',
        Math.ceil(ttlSeconds),
      );
    } catch (error) {
      this.logger.warn(
        `Redis 写入失败 (${key}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.client.del(this.formatKey(key));
    } catch (error) {
      this.logger.warn(
        `Redis 删除失败 (${key}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async delMany(keys: string[]): Promise<void> {
    const uniqueKeys = Array.from(new Set(keys)).filter(
      (key) => key.length > 0,
    );
    if (uniqueKeys.length === 0) {
      return;
    }
    try {
      for (let i = 0; i < uniqueKeys.length; i += DEL_MANY_CHUNK_SIZE) {
        const chunk = uniqueKeys
          .slice(i, i + DEL_MANY_CHUNK_SIZE)
          .map((key) => this.formatKey(key));
        await this.client.del(...chunk);
      }
    } catch (error) {
      this.logger.warn(
        `Redis 批量删除失败 (${uniqueKeys.length} keys): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  isEnabled(): boolean {
    return true;
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.ownsClient) {
      return;
    }
    try {
      if (this.client.status === 'ready') {
        await this.client.quit();
      } else {
        this.client.disconnect();
      }
    } catch {
      this.client.disconnect();
    }
  }
}
