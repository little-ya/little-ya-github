import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service.js';

describe('PrismaService shutdown guard', () => {
  it('onModuleDestroy 后拒绝重新创建锁连接池，避免优雅关闭阶段泄漏连接', async () => {
    const config = new ConfigService({
      DATABASE_URL: 'mysql://nest_app:secret@127.0.0.1:3306/shopping_store',
    });
    const service = new PrismaService(config);
    vi.spyOn(service, '$disconnect').mockResolvedValue();

    await service.onModuleDestroy();

    await expect(service.getAdvisoryLockPool()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
