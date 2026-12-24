import { EventEmitter } from 'node:events';
import type { Redis } from 'ioredis';
import { RedisCacheService } from './redis-cache.service.js';

describe('RedisCacheService', () => {
  it('在 Redis 异常时安全降级，不抛出未捕获错误阻断业务', async () => {
    const fakeClient = Object.assign(new EventEmitter(), {
      status: 'ready',
      get: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      set: vi.fn().mockRejectedValue(new Error('ETIMEDOUT')),
      del: vi.fn().mockRejectedValue(new Error('READONLY')),
      quit: vi.fn().mockResolvedValue('OK'),
      disconnect: vi.fn(),
    });

    const service = new RedisCacheService(
      fakeClient as unknown as Redis,
      'app:',
    );

    expect(await service.get('product:detail:v1:1')).toBeNull();
    await expect(
      service.set('product:detail:v1:1', 'val', 60),
    ).resolves.toBeUndefined();
    await expect(service.del('product:detail:v1:1')).resolves.toBeUndefined();
    await expect(
      service.delMany(['product:detail:v1:1', 'product:detail:v1:2']),
    ).resolves.toBeUndefined();

    expect(fakeClient.get).toHaveBeenCalledWith('app:product:detail:v1:1');
    expect(fakeClient.set).toHaveBeenCalledWith(
      'app:product:detail:v1:1',
      'val',
      'EX',
      60,
    );
    expect(fakeClient.del).toHaveBeenCalledWith(
      'app:product:detail:v1:1',
      'app:product:detail:v1:2',
    );
  });
});
