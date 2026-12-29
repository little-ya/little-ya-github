import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { UNIQUE_WRITE_TX_OPTIONS } from '../../prisma/transaction-lock.util.js';
import { RoleRepository } from './role.repository.js';

describe('RoleRepository', () => {
  it('createRole 在同一事务内锁定锚点行，重名时抛出 409 Conflict', async () => {
    const createMock = vi.fn();
    const queryRawMock = vi.fn().mockResolvedValue([{ id: 1 }]);
    const tx = {
      $queryRaw: queryRawMock,
      role_info: {
        findFirst: vi.fn().mockResolvedValue({ id: 5 }),
        create: createMock,
      },
    };
    const transactionMock = vi.fn((fn: (client: typeof tx) => unknown) =>
      fn(tx),
    );
    const prisma = {
      $transaction: transactionMock,
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    await expect(
      repo.createRole({ role_name: '运营', operatorId: 1 }),
    ).rejects.toThrow(ConflictException);
    expect(createMock).not.toHaveBeenCalled();
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(transactionMock).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: UNIQUE_WRITE_TX_OPTIONS.maxWait,
        timeout: UNIQUE_WRITE_TX_OPTIONS.timeout,
      }),
    );
  });

  it('findRolePermissions 在 RepeatableRead 一致性快照事务内读取角色与权限', async () => {
    const tx = {
      role_info: {
        findFirst: vi.fn().mockResolvedValue({ id: 5 }),
      },
      role_permission_info: {
        findMany: vi.fn().mockResolvedValue([
          {
            permission_info: {
              id: 10,
              permission_name: '角色列表',
              permission_key: 'roleInfo:getListByPage',
              permission_type: 1,
            },
          },
        ]),
      },
    };
    const transactionMock = vi.fn((fn: (client: typeof tx) => unknown) =>
      fn(tx),
    );
    const prisma = {
      $transaction: transactionMock,
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    const res = await repo.findRolePermissions(5);

    expect(res.role_id).toBe(5);
    expect(res.permission_ids).toEqual([10]);
    expect(transactionMock).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  });

  it('softDeleteRole 级联软删 role_info、user_role_info 与 role_permission_info', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }]) // operator exists
        .mockResolvedValueOnce([{ id: 7 }]), // role exists
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 1 }]), // operator does not hold role 7
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      role_info: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      role_permission_info: {
        updateMany: vi.fn().mockResolvedValue({ count: 5 }),
      },
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    const deleted = await repo.softDeleteRole(7, 1);

    expect(deleted).toBe(true);
    expect(tx.role_info.updateMany).toHaveBeenCalledWith({
      where: { id: 7, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
    expect(tx.user_role_info.updateMany).toHaveBeenCalledWith({
      where: { role_id: 7, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
    expect(tx.role_permission_info.updateMany).toHaveBeenCalledWith({
      where: { role_id: 7, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
  });

  it('softDeleteRole 当操作者唯一依赖该角色提供管理权限时抛出 409 防自锁', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 5 }]), // lockProtectedPermissionsForShare
      user_role_info: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ role_id: 1 }])
          .mockResolvedValueOnce([{ role_id: 1 }]),
        updateMany: vi.fn(),
      },
      role_permission_info: {
        findMany: vi.fn().mockResolvedValue([
          {
            role_id: 1,
            permission_info: { permission_key: 'roleInfo:deleteById' },
          },
        ]),
        updateMany: vi.fn(),
      },
      role_info: {
        updateMany: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    await expect(repo.softDeleteRole(1, 1)).rejects.toThrow(ConflictException);
    expect(tx.role_info.updateMany).not.toHaveBeenCalled();
  });

  it('softDeleteRole 当操作者已被软删时抛出 401', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValueOnce([]),
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    await expect(repo.softDeleteRole(3, 99)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('replaceRolePermissions 差量更新并清理历史重复有效绑定', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }]) // operator
        .mockResolvedValueOnce([{ id: 5 }]) // role
        .mockResolvedValueOnce([
          {
            id: 10,
            permission_name: '角色列表',
            permission_key: 'roleInfo:getListByPage',
            permission_type: 1,
          },
          {
            id: 12,
            permission_name: '新增角色',
            permission_key: 'roleInfo:add',
            permission_type: 2,
          },
        ]),
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 1 }]),
      },
      role_permission_info: {
        findMany: vi.fn().mockResolvedValue([
          { id: 101, permission_id: 10 }, // keep
          { id: 102, permission_id: 10 }, // duplicate -> soft delete
          { id: 103, permission_id: 11 }, // removed -> soft delete
        ]),
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    const result = await repo.replaceRolePermissions(5, [12, 10], 1);

    expect(result.permission_ids).toEqual([10, 12]);
    expect(tx.role_permission_info.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [102, 103] }, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
    expect(tx.role_permission_info.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          role_id: 5,
          permission_id: 12,
          is_del: false,
          created_by: 1,
        }),
      ],
    });
  });

  it('replaceRolePermissions 含无效权限 ID 返回 400，角色不存在返回 404', async () => {
    const txMissingRole = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([]),
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 1 }]),
      },
    };
    const repo1 = new RoleRepository({
      $transaction: vi.fn((fn: (c: typeof txMissingRole) => unknown) =>
        fn(txMissingRole),
      ),
    } as unknown as PrismaService);
    await expect(repo1.replaceRolePermissions(999, [1], 1)).rejects.toThrow(
      NotFoundException,
    );

    const txInvalidPerm = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 5 }])
        .mockResolvedValueOnce([
          {
            id: 1,
            permission_name: 'a',
            permission_key: 'a',
            permission_type: 1,
          },
        ]),
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 1 }]),
      },
    };
    const repo2 = new RoleRepository({
      $transaction: vi.fn((fn: (c: typeof txInvalidPerm) => unknown) =>
        fn(txInvalidPerm),
      ),
    } as unknown as PrismaService);
    await expect(repo2.replaceRolePermissions(5, [1, 2], 1)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('replaceRolePermissions 移除当前操作者唯一依赖的授权权限时抛出 409', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([
          {
            id: 6,
            permission_name: '角色授权',
            permission_key: 'rolePermissionInfo:savePermission',
            permission_type: 2,
          },
        ]), // lockActivePermissionsForShare(protectedKeys)
      user_role_info: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ role_id: 1 }])
          .mockResolvedValueOnce([{ role_id: 1 }]),
      },
      role_permission_info: {
        findMany: vi.fn(),
        updateMany: vi.fn(),
        createMany: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    const repo = new RoleRepository(prisma);
    await expect(repo.replaceRolePermissions(1, [], 1)).rejects.toThrow(
      ConflictException,
    );
    expect(tx.role_permission_info.updateMany).not.toHaveBeenCalled();
  });
});
