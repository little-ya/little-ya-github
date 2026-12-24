import type { CacheService } from './cache.interface.js';
import {
  InMemoryCacheService,
  NoopCacheService,
} from './in-memory-cache.service.js';

describe('InMemoryCacheService & NoopCacheService', () => {
  it('支持写入、读取、TTL 过期与批量删除', async () => {
    let now = 1_000_000;
    const cache = new InMemoryCacheService(() => now);

    await cache.set('k1', 'v1', 10);
    await cache.set('k2', 'v2', 10);
    expect(await cache.get('k1')).toBe('v1');
    expect(cache.hasRawKey('k1')).toBe(true);

    now += 10_000;
    expect(await cache.get('k1')).toBeNull();
    expect(cache.hasRawKey('k1')).toBe(false);

    await cache.set('k3', 'v3', 60);
    await cache.set('k4', 'v4', 60);
    await cache.delMany(['k3', 'k4']);
    expect(await cache.get('k3')).toBeNull();
    expect(await cache.get('k4')).toBeNull();
  });

  it('达到容量上限时先清理过期键再按 FIFO 淘汰最旧键', async () => {
    const now = 1_000_000;
    const cache = new InMemoryCacheService(() => now, 2);

    await cache.set('a', '1', 60);
    await cache.set('b', '2', 60);
    await cache.set('c', '3', 60);

    expect(cache.size()).toBe(2);
    expect(await cache.get('a')).toBeNull();
    expect(await cache.get('b')).toBe('2');
    expect(await cache.get('c')).toBe('3');
  });

  it('NoopCacheService 始终未启用且不缓存任何数据', async () => {
    const noop: CacheService = new NoopCacheService();
    expect(noop.isEnabled()).toBe(false);
    await noop.set('k', 'v', 60);
    expect(await noop.get('k')).toBeNull();
  });
});
