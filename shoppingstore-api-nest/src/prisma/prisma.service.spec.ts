import { ConfigService } from '@nestjs/config';
import {
  APP_POOL_ACQUIRE_TIMEOUT_MS,
  APP_POOL_CONNECT_TIMEOUT_MS,
  APP_POOL_IDLE_TIMEOUT_SECONDS,
  APP_POOL_SOCKET_TIMEOUT_MS,
  buildAppPoolConfig,
  poolConfigFromUrl,
  PrismaService,
} from './prisma.service.js';

describe('PrismaService pool config & shutdown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('业务主池配置有界 socketTimeout 且 idleTimeout 小于 socketTimeout，透传 allowPublicKeyRetrieval', () => {
    const base = poolConfigFromUrl(
      'mysql://nest_app:secret@127.0.0.1:3306/shopping_store',
      false,
    );
    const appPool = buildAppPoolConfig(base);
    expect(appPool.allowPublicKeyRetrieval).toBe(true);
    expect(appPool.connectTimeout).toBe(APP_POOL_CONNECT_TIMEOUT_MS);
    expect(appPool.acquireTimeout).toBe(APP_POOL_ACQUIRE_TIMEOUT_MS);
    expect(appPool.socketTimeout).toBe(APP_POOL_SOCKET_TIMEOUT_MS);
    expect(appPool.minimumIdle).toBe(0);
    expect(appPool.idleTimeout).toBe(APP_POOL_IDLE_TIMEOUT_SECONDS);
    expect(appPool.idleTimeout * 1000).toBeLessThan(appPool.socketTimeout);
  });

  it('onModuleDestroy 优雅断开 Prisma 主连接池', async () => {
    const config = new ConfigService({
      DATABASE_URL: 'mysql://nest_app:secret@127.0.0.1:3306/shopping_store',
    });
    const service = new PrismaService(config);
    const disconnectSpy = vi
      .spyOn(service, '$disconnect')
      .mockResolvedValue(undefined);

    await service.onModuleDestroy();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });
});
