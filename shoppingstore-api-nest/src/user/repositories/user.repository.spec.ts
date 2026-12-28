import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AccountLockService } from '../../auth/account-lock.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { UserRepository } from './user.repository.js';

interface MockPrisma {
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
  user_info: {
    findMany: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  role_info: {
    findMany: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
  };
  user_role_info: {
    findMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  forget_admin_password: {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
}

function createMockPrisma(): MockPrisma {
  const mock: MockPrisma = {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    user_info: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    role_info: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    user_role_info: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
    },
    forget_admin_password: {
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
  };
  mock.$transaction.mockImplementation(
    async <T>(cb: (tx: MockPrisma) => Promise<T>): Promise<T> => cb(mock),
  );
  return mock;
}

describe('UserRepository', () => {
  let prisma: MockPrisma;
  let accountLockService: AccountLockService;
  let repository: UserRepository;

  beforeEach(() => {
    prisma = createMockPrisma();
    accountLockService = new AccountLockService(
      prisma as unknown as PrismaService,
    );
    repository = new UserRepository(
      prisma as unknown as PrismaService,
      accountLockService,
    );
  });

  it('aggregates deduplicated active roles in findPage and never selects password', async () => {
    const now = new Date('2026-12-28T00:00:00Z');
    prisma.user_info.findMany.mockResolvedValue([
      {
        id: 2,
        account: 'buyer',
        nick_name: '买家',
        avatar: '',
        telephone: '13800000002',
        email: 'buyer@example.com',
        create_at: now,
        update_at: null,
      },
    ]);
    prisma.user_info.count.mockResolvedValue(1);
    prisma.user_role_info.findMany.mockResolvedValue([
      { user_id: 2, role_info: { id: 2, role_name: 'buyer' } },
      { user_id: 2, role_info: { id: 2, role_name: 'buyer' } },
    ]);

    const res = await repository.findPage({
      page: 1,
      pageSize: 10,
      account: 'buy',
    });

    expect(res.total).toBe(1);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].roles).toEqual([{ id: 2, role_name: 'buyer' }]);
    const selectArg = (
      prisma.user_info.findMany.mock.calls[0][0] as {
        select: Record<string, boolean>;
      }
    ).select;
    expect(selectArg.password).toBeUndefined();
  });

  it('throws UnauthorizedException when updating self profile for soft-deleted user', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(
      repository.updateSelfProfile(99, { nick_name: 'New' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('creates admin user with default buyer role when roleIds is omitted', async () => {
    const now = new Date('2026-12-28T00:00:00Z');
    prisma.$queryRaw
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([{ released: 1 }]);
    prisma.user_info.findFirst.mockResolvedValueOnce(null);
    prisma.role_info.findFirst.mockResolvedValueOnce({
      id: 2,
      role_name: 'buyer',
    });
    prisma.user_info.create.mockResolvedValueOnce({
      id: 50,
      account: 'staff01',
      nick_name: 'staff01',
      avatar: '',
      telephone: '',
      email: '',
      create_at: now,
      update_at: null,
    });
    prisma.user_role_info.createMany.mockResolvedValueOnce({ count: 1 });

    const created = await repository.createByAdmin({
      account: 'staff01',
      passwordHash: '$2b$10$hash',
      nick_name: 'staff01',
      avatar: '',
      telephone: '',
      email: '',
      operatorId: 1,
    });

    expect(created.id).toBe(50);
    expect(created.roles).toEqual([{ id: 2, role_name: 'buyer' }]);
    expect(prisma.user_role_info.createMany).toHaveBeenCalledTimes(1);
  });

  it('rejects createByAdmin with BadRequestException when any explicit role_id is invalid', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([{ released: 1 }]);
    prisma.user_info.findFirst.mockResolvedValueOnce(null);
    prisma.role_info.findMany.mockResolvedValueOnce([
      { id: 1, role_name: 'admin' },
    ]);

    await expect(
      repository.createByAdmin({
        account: 'staff02',
        passwordHash: '$2b$10$hash',
        nick_name: 'staff02',
        avatar: '',
        telephone: '',
        email: '',
        roleIds: [1, 999],
        operatorId: 1,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user_info.create).not.toHaveBeenCalled();
  });

  it('unconditionally acquires AccountLockService and rejects duplicate account on updateByAdmin', async () => {
    prisma.user_info.findFirst.mockResolvedValueOnce({ id: 6 });
    prisma.$queryRaw
      .mockResolvedValueOnce([{ locked: 1 }]) // GET_LOCK
      .mockResolvedValueOnce([{ id: 5 }]) // lockActiveUser
      .mockResolvedValueOnce([{ released: 1 }]); // RELEASE_LOCK

    await expect(
      repository.updateByAdmin({
        userId: 5,
        patch: { account: 'taken_acc' },
        operatorId: 1,
      }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.user_info.updateMany).not.toHaveBeenCalled();
    // 锁前不再做无锁预读，避免 TOCTOU 跳过锁
    expect(prisma.user_info.findFirst).toHaveBeenCalledTimes(1);
  });

  it('soft-deletes user along with active user_role_info and forget_admin_password', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 8 }]);
    prisma.user_info.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.user_role_info.updateMany.mockResolvedValueOnce({ count: 2 });
    prisma.forget_admin_password.updateMany.mockResolvedValueOnce({ count: 1 });

    const deleted = await repository.softDeleteByAdmin(8, 1);

    expect(deleted).toBe(true);
    expect(prisma.user_role_info.updateMany).toHaveBeenCalledWith({
      where: { user_id: 8, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
    expect(prisma.forget_admin_password.updateMany).toHaveBeenCalledWith({
      where: { admin_id: 8, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
  });

  it('diffs roles, deduplicates historical active rows, and inserts only new roles in replaceUserRoles', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 8 }]);
    prisma.role_info.findMany.mockResolvedValueOnce([
      { id: 1, role_name: 'admin' },
      { id: 3, role_name: 'ops' },
    ]);
    // 历史存在重复的 role_id=1（id=10 和 id=11）以及即将移除的 role_id=2（id=12）
    prisma.user_role_info.findMany.mockResolvedValueOnce([
      { id: 10, role_id: 1 },
      { id: 11, role_id: 1 },
      { id: 12, role_id: 2 },
    ]);
    prisma.user_role_info.updateMany.mockResolvedValueOnce({ count: 2 });
    prisma.user_role_info.createMany.mockResolvedValueOnce({ count: 1 });

    const roles = await repository.replaceUserRoles(8, [1, 3], 1);

    expect(roles).toEqual([
      { id: 1, role_name: 'admin' },
      { id: 3, role_name: 'ops' },
    ]);
    expect(prisma.user_role_info.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [11, 12] }, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
    expect(prisma.user_role_info.createMany).toHaveBeenCalledTimes(1);
    const insertedData = (
      prisma.user_role_info.createMany.mock.calls[0][0] as {
        data: Array<{ role_id: number; user_id: number }>;
      }
    ).data;
    expect(insertedData).toHaveLength(1);
    expect(insertedData[0]).toMatchObject({ user_id: 8, role_id: 3 });
  });

  it('throws NotFoundException in replaceUserRoles when target user does not exist', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(repository.replaceUserRoles(999, [2], 1)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects expired password reset token in consumePasswordResetTokenAndUpdatePassword', async () => {
    prisma.forget_admin_password.findFirst.mockResolvedValueOnce({
      id: 7,
      admin_id: 2,
    });
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: 2 }]) // lockActiveUser
      .mockResolvedValueOnce([
        {
          id: 7,
          create_at: new Date(Date.now() - 60 * 60 * 1000),
        },
      ]);

    await expect(
      repository.consumePasswordResetTokenAndUpdatePassword(
        'a'.repeat(36),
        '$2b$10$newhash',
        30 * 60 * 1000,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user_info.updateMany).not.toHaveBeenCalled();
  });

  it('throws ConflictException when password CAS fails in updatePasswordAndRevokeResetTokens', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 10 }]);
    prisma.user_info.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      repository.updatePasswordAndRevokeResetTokens(
        10,
        '$2b$10$stalehash',
        '$2b$10$newhash',
      ),
    ).rejects.toThrow(ConflictException);
    expect(prisma.forget_admin_password.updateMany).not.toHaveBeenCalled();
  });

  it('revokes active reset tokens when email changes in updateSelfProfile', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 10 }]);
    prisma.user_info.findFirst
      .mockResolvedValueOnce({ email: 'old@example.com' })
      .mockResolvedValueOnce({
        id: 10,
        account: 'alice',
        nick_name: 'Alice',
        avatar: '',
        telephone: '',
        email: 'new@example.com',
      });
    prisma.user_info.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.forget_admin_password.updateMany.mockResolvedValueOnce({ count: 1 });

    const updated = await repository.updateSelfProfile(10, {
      email: 'new@example.com',
    });

    expect(updated.email).toBe('new@example.com');
    expect(prisma.forget_admin_password.updateMany).toHaveBeenCalledWith({
      where: { admin_id: 10, is_del: false },
      data: { is_del: true, deleted_by: 10 },
    });
  });

  it('re-checks email under lock in issuePasswordResetToken and leaves anonymous audit fields null', async () => {
    // 邮箱已被并发换绑时返回 null 不签发
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 10 }]);
    prisma.user_info.findFirst.mockResolvedValueOnce({
      email: 'changed@example.com',
    });
    await expect(
      repository.issuePasswordResetToken(10, 'old@example.com', 'a'.repeat(36)),
    ).resolves.toBeNull();
    expect(prisma.forget_admin_password.create).not.toHaveBeenCalled();

    // 邮箱匹配时签发，且匿名操作人 created_by / deleted_by 均为 null
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 10 }]);
    prisma.user_info.findFirst.mockResolvedValueOnce({
      email: 'old@example.com',
    });
    prisma.forget_admin_password.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.forget_admin_password.create.mockResolvedValueOnce({ id: 55 });

    await expect(
      repository.issuePasswordResetToken(10, 'old@example.com', 'a'.repeat(36)),
    ).resolves.toEqual({ id: 55 });
    expect(prisma.forget_admin_password.updateMany).toHaveBeenCalledWith({
      where: { admin_id: 10, is_del: false },
      data: { is_del: true, deleted_by: null },
    });
    expect(prisma.forget_admin_password.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          admin_id: 10,
          created_by: null,
        }),
      }),
    );
  });
});
