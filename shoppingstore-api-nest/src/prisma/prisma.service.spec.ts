import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service.js';

describe('PrismaService shutdown guard', () => {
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

  it('onModuleDestroy 后拒绝重新创建锁连接池，避免优雅关闭阶段泄漏连接', async () => {
    const { service } = createService();

    await service.onModuleDestroy();

    await expect(service.getAdvisoryLockPool()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('onModuleDestroy 区分初始化失败（warn）与 dispose 失败（error），且不阻断主连接池断开', async () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});

    // 1) 初始化失败 -> 记录 warn 并继续 $disconnect
    const { service: s1, disconnectSpy: d1 } = createService();
    (
      s1 as unknown as { advisoryLockAdapterPromise?: Promise<unknown> }
    ).advisoryLockAdapterPromise = Promise.reject(new Error('connect refused'));
    await s1.onModuleDestroy();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('connect refused'),
    );
    expect(errorSpy).not.toHaveBeenCalled();
    expect(d1).toHaveBeenCalledTimes(1);

    // 2) dispose 失败 -> 记录 error 并继续 $disconnect
    const { service: s2, disconnectSpy: d2 } = createService();
    (
      s2 as unknown as { advisoryLockAdapterPromise?: Promise<unknown> }
    ).advisoryLockAdapterPromise = Promise.resolve({
      dispose: vi.fn().mockRejectedValue(new Error('pool close failed')),
    });
    await s2.onModuleDestroy();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('pool close failed'),
    );
    expect(d2).toHaveBeenCalledTimes(1);
  });
});
