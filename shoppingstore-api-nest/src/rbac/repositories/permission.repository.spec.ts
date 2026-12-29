import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { PermissionRepository } from './permission.repository.js';

describe('PermissionRepository', () => {
  it('createPermission 父权限不存在抛出 400，permission_key 冲突抛出 409', async () => {
    const txMissingParent = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }]) // anchor row
        .mockResolvedValueOnce([]), // missing parent
    };
    const repo1 = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof txMissingParent) => unknown) =>
        fn(txMissingParent),
      ),
    } as unknown as PrismaService);
    await expect(
      repo1.createPermission({
        permission_name: '子按钮',
        permission_type: 2,
        permission_key: 'x:add',
        parent_id: 99,
        sort: 0,
        icon: null,
        route_path: null,
        component_path: null,
        marks: null,
        operatorId: 1,
      }),
    ).rejects.toThrow(BadRequestException);

    const txDuplicateKey = {
      $queryRaw: vi.fn().mockResolvedValueOnce([{ id: 1 }]), // anchor row
      permission_info: {
        findFirst: vi.fn().mockResolvedValue({ id: 3 }),
      },
    };
    const repo2 = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof txDuplicateKey) => unknown) =>
        fn(txDuplicateKey),
      ),
    } as unknown as PrismaService);
    await expect(
      repo2.createPermission({
        permission_name: '重复',
        permission_type: 1,
        permission_key: 'roleInfo:add',
        parent_id: 0,
        sort: 0,
        icon: null,
        route_path: null,
        component_path: null,
        marks: null,
        operatorId: 1,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('updatePermission 阻止将节点挂到自身或后代（防环）并允许兼容无关历史环', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValueOnce([
        { id: 1, parent_id: 0, permission_key: 'root' },
        { id: 2, parent_id: 1, permission_key: 'child' },
        { id: 3, parent_id: 2, permission_key: 'grandchild' },
        { id: 41, parent_id: 41, permission_key: 'legacySelfCycle' },
      ]),
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    await expect(
      repo.updatePermission({ id: 1, patch: { parent_id: 3 }, operatorId: 1 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('updatePermission 保留原逻辑键时不因历史重复阻断，修改受保护 key 时触发防自锁 409', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }]) // operator
        .mockResolvedValueOnce([
          { id: 12, permission_key: 'permissionInfo:update' },
        ]),
      permission_info: {
        findFirst: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn(),
      },
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 1 }]),
      },
      role_permission_info: {
        findFirst: vi.fn().mockResolvedValue({ id: 100 }),
        findMany: vi
          .fn()
          // 1) 校验具备 rolePermissionInfo:savePermission 允许修改已绑定权限
          .mockResolvedValueOnce([
            {
              permission_info: {
                permission_key: 'rolePermissionInfo:savePermission',
              },
            },
          ])
          // 2) 防自锁校验发现仅依赖该条 permissionInfo:update
          .mockResolvedValueOnce([
            {
              permission_id: 12,
              permission_info: { permission_key: 'permissionInfo:update' },
            },
          ]),
      },
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    // 即便仅改大小写，由于 PermissionsGuard 大小写敏感，仍会触发防自锁拦截
    await expect(
      repo.updatePermission({
        id: 12,
        patch: { permission_key: 'PERMISSIONINFO:UPDATE' },
        operatorId: 1,
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.permission_info.updateMany).not.toHaveBeenCalled();
  });

  it('updatePermission 对组合变音符变化执行库内判重（命中冲突返回 409），原样回传则跳过判重', async () => {
    const duplicateFindFirst = vi.fn().mockResolvedValue({ id: 2 });
    const txConflict = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 1, permission_key: 'order:read' }]),
      role_permission_info: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      permission_info: {
        findFirst: duplicateFindFirst,
        updateMany: vi.fn(),
      },
    };
    const repo1 = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof txConflict) => unknown) =>
        fn(txConflict),
      ),
    } as unknown as PrismaService);

    await expect(
      repo1.updatePermission({
        id: 1,
        patch: { permission_key: 'o\u0301rder:read' },
        operatorId: 1,
      }),
    ).rejects.toThrow(ConflictException);
    expect(duplicateFindFirst).toHaveBeenCalledTimes(1);

    // 原样回传历史重复 key 时跳过判重，允许更新其他字段
    const sameKeyFindFirst = vi.fn().mockResolvedValue({
      id: 41,
      permission_name: '首页',
      permission_type: 1,
      permission_key: 'firstPage:getListByPage',
      icon: null,
      route_path: '/manager/firstPage',
      component_path: '/views/firstPage/index',
      parent_id: 0,
      sort: 0,
      marks: '已修复',
      create_at: new Date(),
      update_at: new Date(),
    });
    const txSameKey = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([
          { id: 41, permission_key: 'firstPage:getListByPage' },
        ]),
      permission_info: {
        findFirst: sameKeyFindFirst,
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const repo2 = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof txSameKey) => unknown) =>
        fn(txSameKey),
      ),
    } as unknown as PrismaService);

    const updated = await repo2.updatePermission({
      id: 41,
      patch: {
        permission_key: 'firstPage:getListByPage',
        marks: '已修复',
      },
      operatorId: 1,
    });
    expect(updated?.marks).toBe('已修复');
    // 仅最后一次查询返回最新记录，未调用判重查询
    expect(sameKeyFindFirst).toHaveBeenCalledTimes(1);
  });

  it('updatePermission 修改已绑定角色的 permission_key 时，缺少 rolePermissionInfo:savePermission 抛出 403 越权拦截', async () => {
    const updateMany = vi.fn();
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 2 }]) // operator active
        .mockResolvedValueOnce([{ id: 99, permission_key: 'demo:view' }]),
      role_permission_info: {
        findFirst: vi.fn().mockResolvedValue({ id: 500 }), // 已绑定到某有效角色
        findMany: vi.fn().mockResolvedValue([]), // 操作者不含 rolePermissionInfo:savePermission
      },
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 8 }]),
      },
      permission_info: {
        findFirst: vi.fn(),
        updateMany,
      },
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    await expect(
      repo.updatePermission({
        id: 99,
        patch: { permission_key: 'rolePermissionInfo:savePermission' },
        operatorId: 2,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('updatePermission 未绑定角色的权限改名仅凭 permissionInfo:update 放行', async () => {
    const updatedRecord = {
      id: 99,
      permission_name: '演示权限',
      permission_type: 2,
      permission_key: 'demo:renamed',
      icon: null,
      route_path: null,
      component_path: null,
      parent_id: 0,
      sort: 0,
      marks: null,
      create_at: new Date(),
      update_at: new Date(),
    };
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 2 }])
        .mockResolvedValueOnce([{ id: 99, permission_key: 'demo:view' }]),
      role_permission_info: {
        findFirst: vi.fn().mockResolvedValue(null), // 未被任何有效角色绑定
      },
      user_role_info: { findMany: vi.fn() },
      permission_info: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null) // 判重无冲突
          .mockResolvedValueOnce(updatedRecord),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    const updated = await repo.updatePermission({
      id: 99,
      patch: { permission_key: 'demo:renamed' },
      operatorId: 2,
    });

    expect(updated?.permission_key).toBe('demo:renamed');
    expect(tx.user_role_info.findMany).not.toHaveBeenCalled();
  });

  it('updatePermission 已绑定角色的权限改名在持有 rolePermissionInfo:savePermission 时放行', async () => {
    const updatedRecord = {
      id: 99,
      permission_name: '演示权限',
      permission_type: 2,
      permission_key: 'demo:renamed',
      icon: null,
      route_path: null,
      component_path: null,
      parent_id: 0,
      sort: 0,
      marks: null,
      create_at: new Date(),
      update_at: new Date(),
    };
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 2 }])
        .mockResolvedValueOnce([{ id: 99, permission_key: 'demo:view' }]),
      role_permission_info: {
        findFirst: vi.fn().mockResolvedValue({ id: 500 }),
        findMany: vi.fn().mockResolvedValue([
          {
            permission_info: {
              permission_key: 'rolePermissionInfo:savePermission',
            },
          },
        ]),
      },
      user_role_info: {
        findMany: vi.fn().mockResolvedValue([{ role_id: 8 }]),
      },
      permission_info: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(updatedRecord),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    const updated = await repo.updatePermission({
      id: 99,
      patch: { permission_key: 'demo:renamed' },
      operatorId: 2,
    });

    expect(updated?.permission_key).toBe('demo:renamed');
    expect(tx.permission_info.updateMany).toHaveBeenCalledTimes(1);
  });

  it('softDeletePermission 存在未删除子权限时抛出 409，排除自身自引用脏数据', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 10, permission_key: 'menu:root' }]),
      permission_info: {
        count: vi.fn().mockResolvedValue(2),
        updateMany: vi.fn(),
      },
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    await expect(repo.softDeletePermission(10, 1)).rejects.toThrow(
      ConflictException,
    );
    expect(tx.permission_info.count).toHaveBeenCalledWith({
      where: { parent_id: 10, is_del: false, id: { not: 10 } },
    });
  });

  it('softDeletePermission 删除叶子权限时级联软删 role_permission_info', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 1 }])
        .mockResolvedValueOnce([{ id: 20, permission_key: 'postInfo:delete' }]),
      permission_info: {
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      role_permission_info: {
        updateMany: vi.fn().mockResolvedValue({ count: 3 }),
      },
    };
    const repo = new PermissionRepository({
      $transaction: vi.fn((fn: (c: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService);

    const deleted = await repo.softDeletePermission(20, 1);
    expect(deleted).toBe(true);
    expect(tx.role_permission_info.updateMany).toHaveBeenCalledWith({
      where: { permission_id: 20, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
  });
});
