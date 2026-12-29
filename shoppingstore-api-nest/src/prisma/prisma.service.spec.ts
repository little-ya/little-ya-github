import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ADVISORY_LOCK_CONNECT_TIMEOUT_MS,
  ADVISORY_LOCK_IDLE_TIMEOUT_MS,
  ADVISORY_LOCK_POOL_CONNECTION_LIMIT,
  ADVISORY_LOCK_POOL_DRAIN_TIMEOUT_MS,
  ADVISORY_LOCK_POOL_MAX_IDLE,
  APP_POOL_ACQUIRE_TIMEOUT_MS,
  APP_POOL_CONNECT_TIMEOUT_MS,
  APP_POOL_IDLE_TIMEOUT_SECONDS,
  APP_POOL_SOCKET_TIMEOUT_MS,
  buildAdvisoryLockPoolConfig,
  buildAppPoolConfig,
  poolConfigFromUrl,
  PrismaService,
} from './prisma.service.js';

describe('PrismaService pool config & shutdown guard', () => {
  function createService() {
    const config = new ConfigService({
      DATABASE_URL: 'mysql://nest_app:secret@127.0.0.1:3306/shopping_store',
    });
    const service = new PrismaService(config);
    const disconnectSpy = vi
      .spyOn(service, '$disconnect')
      .mockResolvedValue(undefined);
    return { service, disconnectSpy };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('业务主池配置有界 socketTimeout 且 idleTimeout 小于 socketTimeout，mysql2 锁池不设全局 socketTimeout', () => {
    const base = poolConfigFromUrl(
      'mysql://nest_app:secret@127.0.0.1:3306/shopping_store',
      false,
    );
    const appPool = buildAppPoolConfig(base);
    expect(appPool.connectTimeout).toBe(APP_POOL_CONNECT_TIMEOUT_MS);
    expect(appPool.acquireTimeout).toBe(APP_POOL_ACQUIRE_TIMEOUT_MS);
    expect(appPool.socketTimeout).toBe(APP_POOL_SOCKET_TIMEOUT_MS);
    expect(appPool.minimumIdle).toBe(0);
    expect(appPool.idleTimeout).toBe(APP_POOL_IDLE_TIMEOUT_SECONDS);
    expect(appPool.idleTimeout * 1000).toBeLessThan(appPool.socketTimeout);

    const lockPool = buildAdvisoryLockPoolConfig(base);
    expect(lockPool.allowPublicKeyRetrieval).toBe(true);
    expect(lockPool.connectionLimit).toBe(ADVISORY_LOCK_POOL_CONNECTION_LIMIT);
    expect(lockPool.maxIdle).toBe(ADVISORY_LOCK_POOL_MAX_IDLE);
    expect(lockPool.maxIdle).toBeLessThan(lockPool.connectionLimit!);
    expect(lockPool.connectTimeout).toBe(ADVISORY_LOCK_CONNECT_TIMEOUT_MS);
    expect(lockPool.idleTimeout).toBe(ADVISORY_LOCK_IDLE_TIMEOUT_MS);
    expect(lockPool.waitForConnections).toBe(true);
    expect('socketTimeout' in lockPool).toBe(false);
    // 停机排空超时必须大于业务主池 socketTimeout，保证持锁写事务结束或熔断前不提前放锁
    expect(ADVISORY_LOCK_POOL_DRAIN_TIMEOUT_MS).toBeGreaterThan(
      APP_POOL_SOCKET_TIMEOUT_MS,
    );
  });

  it('getAdvisoryLockPool 同步创建原生 mysql2 池不发探测查询，且 onModuleDestroy 后拒绝新建', async () => {
    const { service } = createService();

    // 不依赖真实 MySQL 服务：mysql2.createPool 懒建连同步返回池对象，无 SELECT VERSION() 阻塞
    const pool = await service.getAdvisoryLockPool();
    expect(typeof pool.getConnection).toBe('function');
    expect(typeof pool.end).toBe('function');

    await service.onModuleDestroy();

    await expect(service.getAdvisoryLockPool()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('onModuleDestroy 在锁池关闭失败时记录 error 日志，且不阻断主连接池断开', async () => {
    const errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});

    const { service, disconnectSpy } = createService();
    (
      service as unknown as {
        advisoryLockPool?: { end: () => Promise<void> };
      }
    ).advisoryLockPool = {
      end: vi.fn().mockRejectedValue(new Error('pool close failed')),
    };

    await service.onModuleDestroy();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('pool close failed'),
    );
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });
});
