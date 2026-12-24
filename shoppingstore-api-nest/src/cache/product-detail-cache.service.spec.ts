import type { ProductItemDto } from '../product/dto/product-response.dto.js';
import type { CacheConfig } from './cache-config.js';
import type { CacheService } from './cache.interface.js';
import { InMemoryCacheService } from './in-memory-cache.service.js';
import {
  buildProductDetailCacheKey,
  ProductDetailCacheService,
} from './product-detail-cache.service.js';

function makeProductDto(id: number, stock = 10): ProductItemDto {
  return {
    id,
    product_name: `商品-${id}`,
    product_size: '标准装',
    product_price: 99.5,
    stock,
    product_detail: '商品详情',
    classification_id: 1,
    classification: { id: 1, product_type: '数码' },
    photos: [],
    create_at: '2026-01-01T00:00:00.000Z',
    update_at: null,
  };
}

const DEFAULT_CONFIG: CacheConfig = {
  driver: 'memory',
  keyPrefix: 'test:',
  productDetailTtlSeconds: 300,
  productDetailJitterSeconds: 30,
  productNullTtlSeconds: 30,
};

describe('ProductDetailCacheService', () => {
  it('命中缓存时不回源 DB，失效后重新回源并更新缓存', async () => {
    const cache = new InMemoryCacheService();
    const service = new ProductDetailCacheService(cache, DEFAULT_CONFIG);
    const loader = vi
      .fn<() => Promise<ProductItemDto | null>>()
      .mockResolvedValueOnce(makeProductDto(1, 10))
      .mockResolvedValueOnce(makeProductDto(1, 8));

    const first = await service.getOrLoad(1, loader);
    const second = await service.getOrLoad(1, loader);

    expect(first?.stock).toBe(10);
    expect(second?.stock).toBe(10);
    expect(loader).toHaveBeenCalledTimes(1);

    await service.invalidate(1);
    const afterInvalidate = await service.getOrLoad(1, loader);
    expect(afterInvalidate?.stock).toBe(8);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('对不存在商品写入短 TTL 负缓存，防止穿透 DB', async () => {
    const setSpy = vi.fn().mockResolvedValue(undefined);
    const inner = new InMemoryCacheService();
    const wrapped: CacheService = {
      get: (k) => inner.get(k),
      set: async (k, v, ttl) => {
        setSpy(k, v, ttl);
        await inner.set(k, v, ttl);
      },
      del: (k) => inner.del(k),
      delMany: (ks) => inner.delMany(ks),
      isEnabled: () => true,
    };

    const service = new ProductDetailCacheService(wrapped, DEFAULT_CONFIG);
    const loader = vi
      .fn<() => Promise<ProductItemDto | null>>()
      .mockResolvedValue(null);

    expect(await service.getOrLoad(404, loader)).toBeNull();
    expect(await service.getOrLoad(404, loader)).toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith(
      buildProductDetailCacheKey(404),
      JSON.stringify({ kind: 'miss' }),
      30,
    );
  });

  it('并发回源触发 Singleflight 请求合并，仅执行 1 次 DB 查询', async () => {
    const cache = new InMemoryCacheService();
    const service = new ProductDetailCacheService(cache, DEFAULT_CONFIG);

    let resolveLoader!: (value: ProductItemDto | null) => void;
    const loader = vi.fn<() => Promise<ProductItemDto | null>>(
      () =>
        new Promise((resolve) => {
          resolveLoader = resolve;
        }),
    );

    const p1 = service.getOrLoad(5, loader);
    const p2 = service.getOrLoad(5, loader);
    const p3 = service.getOrLoad(5, loader);

    await Promise.resolve();
    resolveLoader(makeProductDto(5, 20));

    const results = await Promise.all([p1, p2, p3]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(results.every((item) => item?.id === 5 && item.stock === 20)).toBe(
      true,
    );
  });

  it('检测到损坏 JSON 缓存时自动清理并回源，正常数据 TTL 含抖动区间', async () => {
    const setSpy = vi.fn().mockResolvedValue(undefined);
    const delSpy = vi.fn().mockResolvedValue(undefined);
    const mockCache: CacheService = {
      get: vi.fn().mockResolvedValue('{broken-json'),
      set: setSpy,
      del: delSpy,
      delMany: vi.fn().mockResolvedValue(undefined),
      isEnabled: () => true,
    };

    const service = new ProductDetailCacheService(mockCache, DEFAULT_CONFIG);
    const loaded = await service.getOrLoad(9, async () => makeProductDto(9, 3));

    expect(loaded?.id).toBe(9);
    expect(delSpy).toHaveBeenCalledWith(buildProductDetailCacheKey(9));
    expect(setSpy).toHaveBeenCalledTimes(1);
    const ttl = setSpy.mock.calls[0][2] as number;
    expect(ttl).toBeGreaterThanOrEqual(300);
    expect(ttl).toBeLessThanOrEqual(330);
  });

  it('invalidateMany 去重并跳过非法 ID', async () => {
    const delMany = vi.fn().mockResolvedValue(undefined);
    const mockCache: CacheService = {
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      delMany,
      isEnabled: () => true,
    };

    const service = new ProductDetailCacheService(mockCache, DEFAULT_CONFIG);
    await service.invalidateMany([1, 2, 1, 0, -3, 2]);

    expect(delMany).toHaveBeenCalledWith([
      buildProductDetailCacheKey(1),
      buildProductDetailCacheKey(2),
    ]);
  });

  it('回源期间发生并发 invalidate 时不回写旧快照，后续请求重新回源', async () => {
    const cache = new InMemoryCacheService();
    const service = new ProductDetailCacheService(cache, DEFAULT_CONFIG);

    let resolveStale!: (value: ProductItemDto | null) => void;
    const staleLoader = vi.fn<() => Promise<ProductItemDto | null>>(
      () =>
        new Promise((resolve) => {
          resolveStale = resolve;
        }),
    );

    const firstRead = service.getOrLoad(7, staleLoader);
    await Promise.resolve();

    // 写操作提交并触发失效，此时 firstRead 尚未结束
    await service.invalidate(7);
    resolveStale(makeProductDto(7, 10));
    await firstRead;

    // 缓存不应包含旧值（stock=10），下一次读取必须重新回源获取新值（stock=8）
    expect(cache.hasRawKey(buildProductDetailCacheKey(7))).toBe(false);
    const freshLoader = vi
      .fn<() => Promise<ProductItemDto | null>>()
      .mockResolvedValueOnce(makeProductDto(7, 8));
    const fresh = await service.getOrLoad(7, freshLoader);
    expect(fresh?.stock).toBe(8);
    expect(freshLoader).toHaveBeenCalledTimes(1);
  });
});
