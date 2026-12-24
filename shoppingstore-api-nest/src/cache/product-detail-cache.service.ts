import { randomInt } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ProductItemDto } from '../product/dto/product-response.dto.js';
import type { CacheConfig } from './cache-config.js';
import {
  CACHE_CONFIG,
  CACHE_SERVICE,
  type CacheService,
} from './cache.interface.js';

type CachedProductEnvelope =
  { kind: 'hit'; value: ProductItemDto } | { kind: 'miss' };

interface InFlightEntry {
  promise: Promise<ProductItemDto | null>;
  invalidated: boolean;
}

export function buildProductDetailCacheKey(productId: number): string {
  return `product:detail:v1:${productId}`;
}

function parseEnvelope(raw: string): CachedProductEnvelope | null {
  try {
    const parsed = JSON.parse(raw) as Partial<CachedProductEnvelope>;
    if (parsed.kind === 'miss') {
      return { kind: 'miss' };
    }
    if (
      parsed.kind === 'hit' &&
      parsed.value &&
      typeof parsed.value === 'object' &&
      typeof parsed.value.id === 'number'
    ) {
      return { kind: 'hit', value: parsed.value };
    }
    return null;
  } catch {
    return null;
  }
}

@Injectable()
export class ProductDetailCacheService {
  private readonly logger = new Logger(ProductDetailCacheService.name);
  // 内存占用严格为 O(当前并发回源数)，通过 entry.invalidated 防止并发写后旧快照回写缓存。
  // 该失效标记仅对当前进程内回源有效；多实例部署时跨实例回源与失效存在竞态，
  // 需改用缓存版本号或延迟双删（已记录于 roadmap 技术债）。
  private readonly inFlight = new Map<number, InFlightEntry>();

  constructor(
    @Inject(CACHE_SERVICE)
    private readonly cacheService: CacheService,
    @Inject(CACHE_CONFIG)
    private readonly config: CacheConfig,
  ) {}

  async getOrLoad(
    productId: number,
    loader: () => Promise<ProductItemDto | null>,
  ): Promise<ProductItemDto | null> {
    if (!this.cacheService.isEnabled()) {
      return loader();
    }

    const key = buildProductDetailCacheKey(productId);
    const raw = await this.cacheService.get(key);
    if (raw !== null) {
      const parsed = parseEnvelope(raw);
      if (parsed) {
        return parsed.kind === 'hit' ? parsed.value : null;
      }
      this.logger.warn(`检测到损坏的商品详情缓存数据 (${key})，将清理并回源`);
      await this.cacheService.del(key);
    }

    const existingFlight = this.inFlight.get(productId);
    if (existingFlight) {
      return existingFlight.promise;
    }

    const entry: InFlightEntry = {
      invalidated: false,
      promise: Promise.resolve(null),
    };

    entry.promise = (async () => {
      const loaded = await loader();
      // 若回源期间发生了同商品写失效，绝不回写可能已过期的旧快照
      if (entry.invalidated) {
        return loaded;
      }

      if (loaded === null) {
        const missEnvelope: CachedProductEnvelope = { kind: 'miss' };
        await this.cacheService.set(
          key,
          JSON.stringify(missEnvelope),
          this.config.productNullTtlSeconds,
        );
        return null;
      }

      const jitter =
        this.config.productDetailJitterSeconds > 0
          ? randomInt(0, this.config.productDetailJitterSeconds + 1)
          : 0;
      const ttl = this.config.productDetailTtlSeconds + jitter;
      const hitEnvelope: CachedProductEnvelope = { kind: 'hit', value: loaded };
      await this.cacheService.set(key, JSON.stringify(hitEnvelope), ttl);
      return loaded;
    })();

    this.inFlight.set(productId, entry);
    try {
      return await entry.promise;
    } finally {
      if (this.inFlight.get(productId) === entry) {
        this.inFlight.delete(productId);
      }
    }
  }

  async invalidate(productId: number): Promise<void> {
    if (
      !this.cacheService.isEnabled() ||
      !Number.isInteger(productId) ||
      productId <= 0
    ) {
      return;
    }
    this.markInFlightInvalidated(productId);
    await this.cacheService.del(buildProductDetailCacheKey(productId));
  }

  async invalidateMany(productIds: Iterable<number>): Promise<void> {
    if (!this.cacheService.isEnabled()) {
      return;
    }
    const keys: string[] = [];
    const seen = new Set<number>();
    for (const id of productIds) {
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) {
        continue;
      }
      seen.add(id);
      this.markInFlightInvalidated(id);
      keys.push(buildProductDetailCacheKey(id));
    }
    if (keys.length === 0) {
      return;
    }
    await this.cacheService.delMany(keys);
  }

  private markInFlightInvalidated(productId: number): void {
    const active = this.inFlight.get(productId);
    if (active) {
      active.invalidated = true;
      this.inFlight.delete(productId);
    }
  }
}
