import { ConflictException } from '@nestjs/common';
import { AccountLockService } from '../../auth/account-lock.service.js';
import {
  AdvisoryLockService,
  MAX_CONCURRENT_ADVISORY_LOCKS,
} from '../../prisma/advisory-lock.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import {
  buildRbacLockKey,
  normalizeRbacKeyForLock,
  RbacLockService,
} from './rbac-lock.service.js';

describe('RbacLockService & shared AdvisoryLockService', () => {
  it('对齐 MySQL 排序规则归一化大小写与变音符', () => {
    expect(normalizeRbacKeyForLock('  OpsAdmin ')).toBe('opsadmin');
    expect(normalizeRbacKeyForLock('Ädmin')).toBe('admin');
    expect(buildRbacLockKey('rbac:role:', 'Admin')).toBe(
      buildRbacLockKey('rbac:role:', 'admin'),
    );
    expect(buildRbacLockKey('rbac:role:', 'admin')).not.toBe(
      buildRbacLockKey('rbac:perm:', 'admin'),
    );
  });

  it('成功获取锁执行业务后释放锁，锁释放失败记录 error 日志且不吞业务返回值', async () => {
    const queries: string[] = [];
    const prisma = {
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: ReturnType<typeof vi.fn> }) => unknown) =>
          fn({
            $queryRaw: vi.fn((sql: TemplateStringsArray) => {
              const text = sql.join('?');
              queries.push(text);
              if (text.includes('GET_LOCK')) {
                return Promise.resolve([
                  { locked: 1, lockKey: 'rbac:role:abcd' },
                ]);
              }
              return Promise.reject(new Error('connection dropped on release'));
            }),
          }),
      ),
    } as unknown as PrismaService;

    const lockService = new RbacLockService(prisma);
    const result = await lockService.withRoleNameLock('ops', async () => 'ok');
    expect(result).toBe('ok');
    expect(queries).toHaveLength(2);
  });

  it('获取锁超时或失败时抛出 409 Conflict', async () => {
    const prisma = {
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: ReturnType<typeof vi.fn> }) => unknown) =>
          fn({
            $queryRaw: vi.fn().mockResolvedValue([{ locked: 0 }]),
          }),
      ),
    } as unknown as PrismaService;

    const lockService = new RbacLockService(prisma);
    await expect(
      lockService.withPermissionKeyLock('roleInfo:add', async () => 'never'),
    ).rejects.toThrow(ConflictException);
  });

  it('将 Prisma P2002 唯一冲突兜底转换为 409 Conflict', async () => {
    const prisma = {
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: ReturnType<typeof vi.fn> }) => unknown) =>
          fn({
            $queryRaw: vi
              .fn()
              .mockResolvedValueOnce([{ locked: 1, lockKey: 'rbac:role:1' }])
              .mockResolvedValueOnce([{ released: 1 }]),
          }),
      ),
    } as unknown as PrismaService;

    const lockService = new RbacLockService(prisma);
    await expect(
      lockService.withRoleNameLock('admin', async () => {
        const err = new Error('Unique constraint failed') as Error & {
          code: string;
        };
        err.code = 'P2002';
        throw err;
      }),
    ).rejects.toThrow('角色名称已存在');
  });

  it('同键并发请求在进程内严格串行', async () => {
    let activeCount = 0;
    let maxActive = 0;

    const prisma = {
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: ReturnType<typeof vi.fn> }) => unknown) =>
          fn({
            $queryRaw: vi
              .fn()
              .mockResolvedValue([{ locked: 1, lockKey: 'rbac:role:k' }]),
          }),
      ),
    } as unknown as PrismaService;

    const lockService = new RbacLockService(prisma);
    const order: number[] = [];

    await Promise.all([
      lockService.withRoleNameLock('Ops', async () => {
        activeCount += 1;
        maxActive = Math.max(maxActive, activeCount);
        order.push(1);
        await new Promise((r) => setTimeout(r, 15));
        activeCount -= 1;
      }),
      lockService.withRoleNameLock('ops', async () => {
        activeCount += 1;
        maxActive = Math.max(maxActive, activeCount);
        order.push(2);
        activeCount -= 1;
      }),
    ]);

    expect(maxActive).toBe(1);
    expect(order).toEqual([1, 2]);
  });

  it('AccountLockService 与 RbacLockService 共享同一全局并发槽位上限，防止连接池自死锁', async () => {
    let activeCount = 0;
    let maxActive = 0;

    const prisma = {
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: ReturnType<typeof vi.fn> }) => unknown) =>
          fn({
            $queryRaw: vi
              .fn()
              .mockResolvedValue([{ locked: 1, lockKey: 'shared:k' }]),
          }),
      ),
    } as unknown as PrismaService;

    const sharedAdvisoryLock = new AdvisoryLockService(prisma);
    const accountLock = new AccountLockService(prisma, sharedAdvisoryLock);
    const rbacLock = new RbacLockService(prisma, sharedAdvisoryLock);

    const holdWork = async () => {
      activeCount += 1;
      maxActive = Math.max(maxActive, activeCount);
      await new Promise((r) => setTimeout(r, 15));
      activeCount -= 1;
    };

    await Promise.all([
      accountLock.withAccountLock('u1', holdWork),
      accountLock.withAccountLock('u2', holdWork),
      accountLock.withAccountLock('u3', holdWork),
      accountLock.withAccountLock('u4', holdWork),
      rbacLock.withRoleNameLock('r1', holdWork),
      rbacLock.withRoleNameLock('r2', holdWork),
      rbacLock.withPermissionKeyLock('p1', holdWork),
      rbacLock.withPermissionKeyLock('p2', holdWork),
    ]);

    expect(maxActive).toBe(MAX_CONCURRENT_ADVISORY_LOCKS);
  });
});
