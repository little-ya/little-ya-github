import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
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

  it('独立锁连接池路径：正常释放归还连接；RELEASE_LOCK 失败或异常返回时销毁物理连接避免会话锁泄漏', async () => {
    const releaseNormal = vi.fn();
    const destroyNormal = vi.fn();
    const normalConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([{ locked: 1, lockKey: 'rbac:role:ok' }])
        .mockResolvedValueOnce([{ released: 1 }]),
      release: releaseNormal,
      destroy: destroyNormal,
    };

    const releaseBroken = vi.fn();
    const destroyBroken = vi.fn();
    const brokenReleaseConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([{ locked: 1, lockKey: 'rbac:role:broken' }])
        .mockRejectedValueOnce(new Error('socket timeout on RELEASE_LOCK')),
      release: releaseBroken,
      destroy: destroyBroken,
    };

    const releaseZero = vi.fn();
    const destroyZero = vi.fn();
    const unexpectedZeroConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([{ locked: 1, lockKey: 'rbac:role:zero' }])
        .mockResolvedValueOnce([{ released: 0 }]),
      release: releaseZero,
      destroy: destroyZero,
    };

    const getConnection = vi
      .fn()
      .mockResolvedValueOnce(normalConn)
      .mockResolvedValueOnce(brokenReleaseConn)
      .mockResolvedValueOnce(unexpectedZeroConn);

    const prismaWithPool = {
      getAdvisoryLockPool: vi.fn().mockResolvedValue({ getConnection }),
    } as unknown as PrismaService;

    const advisoryLock = new AdvisoryLockService(prismaWithPool);
    const rbacLock = new RbacLockService(prismaWithPool, advisoryLock);

    await expect(
      rbacLock.withRoleNameLock('ok', async () => 'done-1'),
    ).resolves.toBe('done-1');
    expect(releaseNormal).toHaveBeenCalledTimes(1);
    expect(destroyNormal).not.toHaveBeenCalled();

    // RELEASE_LOCK 抛错：保留业务返回值，并销毁物理连接而不归还连接池
    await expect(
      rbacLock.withRoleNameLock('broken', async () => 'done-2'),
    ).resolves.toBe('done-2');
    expect(destroyBroken).toHaveBeenCalledTimes(1);
    expect(releaseBroken).not.toHaveBeenCalled();

    // RELEASE_LOCK 返回 0（异常状态）：保留业务返回值并销毁物理连接
    await expect(
      rbacLock.withRoleNameLock('zero', async () => 'done-3'),
    ).resolves.toBe('done-3');
    expect(destroyZero).toHaveBeenCalledTimes(1);
    expect(releaseZero).not.toHaveBeenCalled();
  });

  it('独立锁池路径：GET_LOCK 返回 NULL 视为服务端异常（503）并销毁连接，不当作普通 409 归还', async () => {
    const releaseNull = vi.fn();
    const destroyNull = vi.fn();
    const nullConn = {
      query: vi.fn().mockResolvedValueOnce([{ locked: null }]),
      release: releaseNull,
      destroy: destroyNull,
    };

    const prismaWithPool = {
      getAdvisoryLockPool: vi.fn().mockResolvedValue({
        getConnection: vi.fn().mockResolvedValue(nullConn),
      }),
    } as unknown as PrismaService;

    const advisoryLock = new AdvisoryLockService(prismaWithPool);
    await expect(
      advisoryLock.withLock(
        {
          namespace: 'rbac:role:',
          key: 'null_case',
          duplicateMessage: 'dup',
          busyMessage: 'busy',
        },
        async () => 'never',
      ),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(destroyNull).toHaveBeenCalledTimes(1);
    expect(releaseNull).not.toHaveBeenCalled();
  });

  it('独立锁池路径：GET_LOCK 与 getConnection 挂起超过超时上限时销毁连接并释放信号量槽位', async () => {
    const destroyHanging = vi.fn();
    const releaseHanging = vi.fn();
    const hangingConn = {
      query: vi.fn(() => new Promise(() => {})),
      release: releaseHanging,
      destroy: destroyHanging,
    };

    const destroyLate = vi.fn();
    let resolveLateConn!: (conn: unknown) => void;
    const lateConnPromise = new Promise((resolve) => {
      resolveLateConn = resolve;
    });

    const normalConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([{ locked: 1, lockKey: 'rbac:role:next' }])
        .mockResolvedValueOnce([{ released: 1 }]),
      release: vi.fn(),
      destroy: vi.fn(),
    };

    const getConnection = vi
      .fn()
      .mockResolvedValueOnce(hangingConn)
      .mockReturnValueOnce(lateConnPromise)
      .mockResolvedValueOnce(normalConn);

    const prismaWithPool = {
      getAdvisoryLockPool: vi.fn().mockResolvedValue({ getConnection }),
    } as unknown as PrismaService;

    const advisoryLock = new AdvisoryLockService(prismaWithPool);

    // 1) GET_LOCK 挂起超时 -> 503 + 销毁连接
    await expect(
      advisoryLock.withLock(
        {
          namespace: 'rbac:role:',
          key: 'hang_get_lock',
          duplicateMessage: 'dup',
          busyMessage: 'busy',
          txTimeoutMs: 30,
        },
        async () => 'never',
      ),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(destroyHanging).toHaveBeenCalledTimes(1);
    expect(releaseHanging).not.toHaveBeenCalled();

    // 2) getConnection 挂起超时 -> 503，且迟到连接 resolve 后自动销毁
    await expect(
      advisoryLock.withLock(
        {
          namespace: 'rbac:role:',
          key: 'hang_get_conn',
          duplicateMessage: 'dup',
          busyMessage: 'busy',
          txTimeoutMs: 30,
        },
        async () => 'never',
      ),
    ).rejects.toThrow(ServiceUnavailableException);

    resolveLateConn({
      query: vi.fn(),
      release: vi.fn(),
      destroy: destroyLate,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(destroyLate).toHaveBeenCalledTimes(1);

    // 3) 槽位已正常归还，后续请求可立即成功执行
    await expect(
      advisoryLock.withLock(
        {
          namespace: 'rbac:role:',
          key: 'normal_after_timeout',
          duplicateMessage: 'dup',
          busyMessage: 'busy',
          txTimeoutMs: 500,
        },
        async () => 'recovered',
      ),
    ).resolves.toBe('recovered');
  });

  it('持锁业务事务因底层 socketTimeout 终止时，严格在业务终止后才释放命名锁并释放槽位', async () => {
    const events: string[] = [];
    const makeConn = () => ({
      query: vi.fn(async (sql: string) => {
        if (sql.includes('GET_LOCK')) {
          events.push('get_lock');
          return [{ locked: 1, lockKey: 'rbac:role:tx_err' }];
        }
        events.push('release_lock');
        return [{ released: 1 }];
      }),
      release: vi.fn(),
      destroy: vi.fn(),
    });

    const prismaWithPool = {
      getAdvisoryLockPool: vi.fn().mockResolvedValue({
        getConnection: vi.fn(async () => makeConn()),
      }),
    } as unknown as PrismaService;

    const advisoryLock = new AdvisoryLockService(prismaWithPool);

    await expect(
      advisoryLock.withLock(
        {
          namespace: 'rbac:role:',
          key: 'commit_timeout',
          duplicateMessage: 'dup',
          busyMessage: 'busy',
        },
        async () => {
          events.push('tx_start');
          await new Promise((r) => setTimeout(r, 20));
          events.push('tx_socket_timeout_abort');
          throw new Error('ER_SOCKET_TIMEOUT: commit aborted');
        },
      ),
    ).rejects.toThrow('ER_SOCKET_TIMEOUT');

    // 验证严格顺序：先取锁 -> 业务事务彻底终止 -> 再释放命名锁，绝不提前放锁
    expect(events).toEqual([
      'get_lock',
      'tx_start',
      'tx_socket_timeout_abort',
      'release_lock',
    ]);

    // 槽位已归还，后续请求可立即执行
    await expect(
      advisoryLock.withLock(
        {
          namespace: 'rbac:role:',
          key: 'commit_timeout',
          duplicateMessage: 'dup',
          busyMessage: 'busy',
        },
        async () => 'next-ok',
      ),
    ).resolves.toBe('next-ok');
  });
});
