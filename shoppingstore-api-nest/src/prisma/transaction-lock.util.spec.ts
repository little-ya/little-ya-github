import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from './prisma.service.js';
import {
  isInnoDbDeadlockError,
  isInnoDbLockWaitTimeoutError,
  isPrismaUniqueError,
  UNIQUE_WRITE_TX_OPTIONS,
  withAnchorRowLockedTransaction,
} from './transaction-lock.util.js';

describe('transaction-lock.util', () => {
  it('非空表走 ReadCommitted 单事务并传入锚点行 id', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ id: BigInt(1) }]);
    const tx = { $queryRaw: queryRaw };
    const transaction = vi
      .fn()
      .mockImplementation(
        async <T>(cb: (client: typeof tx) => Promise<T>): Promise<T> => cb(tx),
      );
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    const result = await withAnchorRowLockedTransaction(
      prisma,
      {
        table: 'role_info',
        duplicateMessage: '角色名称已存在',
        busyMessage: '角色操作请求处理中，请稍后重试',
      },
      async (_tx, anchorId) => {
        expect(anchorId).toBe(1);
        return 'created';
      },
    );

    expect(result).toBe('created');
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: UNIQUE_WRITE_TX_OPTIONS.maxWait,
      timeout: UNIQUE_WRITE_TX_OPTIONS.timeout,
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('空表场景自动回退 RepeatableRead 并在 P2034/1213 死锁后重试成功', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([]) // ReadCommitted 探测为空表
      .mockResolvedValueOnce([]) // RepeatableRead 第 1 次
      .mockResolvedValueOnce([{ id: 1 }]); // RepeatableRead 重试第 2 次
    const tx = { $queryRaw: queryRaw };
    const transaction = vi
      .fn()
      .mockImplementation(
        async <T>(cb: (client: typeof tx) => Promise<T>): Promise<T> => cb(tx),
      );
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    let attempts = 0;
    const result = await withAnchorRowLockedTransaction(
      prisma,
      {
        table: 'user_info',
        duplicateMessage: '账号已存在',
        busyMessage: '账号操作请求处理中，请稍后重试',
      },
      async (_tx, anchorId) => {
        attempts += 1;
        if (attempts === 1) {
          throw { code: 'P2034' };
        }
        return `ok:${anchorId}`;
      },
    );

    expect(result).toBe('ok:1');
    expect(transaction).toHaveBeenCalledTimes(3);
    expect(transaction).toHaveBeenNthCalledWith(2, expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: UNIQUE_WRITE_TX_OPTIONS.maxWait,
      timeout: UNIQUE_WRITE_TX_OPTIONS.timeout,
    });
  });

  it('将 P2002 映射为 409，将 1205/1213/P2034/P2028 与驱动超时映射为 409 busy', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ id: 1 }]);
    const tx = { $queryRaw: queryRaw };
    const transaction = vi
      .fn()
      .mockImplementation(
        async <T>(cb: (client: typeof tx) => Promise<T>): Promise<T> => cb(tx),
      );
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    await expect(
      withAnchorRowLockedTransaction(
        prisma,
        {
          table: 'permission_info',
          duplicateMessage: '权限标识已存在',
          busyMessage: '权限操作请求处理中，请稍后重试',
        },
        async () => {
          throw { code: 'P2002' };
        },
      ),
    ).rejects.toThrow(new ConflictException('权限标识已存在'));

    await expect(
      withAnchorRowLockedTransaction(
        prisma,
        {
          table: 'permission_info',
          duplicateMessage: '权限标识已存在',
          busyMessage: '权限操作请求处理中，请稍后重试',
        },
        async () => {
          throw {
            meta: {
              driverAdapterError: { cause: { originalCode: '1205' } },
            },
          };
        },
      ),
    ).rejects.toThrow(new ConflictException('权限操作请求处理中，请稍后重试'));

    for (const busyError of [
      { code: 'P2034' },
      { code: 'P2028' },
      { code: 'P2024' },
      { errno: 1213 },
      new Error('Socket timeout'),
    ]) {
      await expect(
        withAnchorRowLockedTransaction(
          prisma,
          {
            table: 'permission_info',
            duplicateMessage: '权限标识已存在',
            busyMessage: '权限操作请求处理中，请稍后重试',
          },
          async () => {
            throw busyError;
          },
        ),
      ).rejects.toThrow(
        new ConflictException('权限操作请求处理中，请稍后重试'),
      );
    }

    expect(isPrismaUniqueError({ code: 'P2002' })).toBe(true);
    expect(
      isInnoDbLockWaitTimeoutError(new Error('Lock wait timeout exceeded')),
    ).toBe(true);
    expect(isInnoDbDeadlockError({ errno: 1213 })).toBe(true);
  });

  it('空表回退连续 3 次 P2034 死锁耗尽后抛出 409 ConflictException 而非 500', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const tx = { $queryRaw: queryRaw };
    const transaction = vi
      .fn()
      .mockImplementation(
        async <T>(cb: (client: typeof tx) => Promise<T>): Promise<T> => cb(tx),
      );
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    await expect(
      withAnchorRowLockedTransaction(
        prisma,
        {
          table: 'role_info',
          duplicateMessage: '角色名称已存在',
          busyMessage: '角色操作请求处理中，请稍后重试',
        },
        async () => {
          throw { code: 'P2034' };
        },
      ),
    ).rejects.toThrow(new ConflictException('角色操作请求处理中，请稍后重试'));
    // 1 次 ReadCommitted 探测空表 + 3 次 RepeatableRead 重试
    expect(transaction).toHaveBeenCalledTimes(4);
  });
});
