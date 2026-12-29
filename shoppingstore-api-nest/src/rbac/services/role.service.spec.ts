import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthService } from '../../auth/auth.service.js';
import { DEFAULT_BUYER_ROLE_ID } from '../rbac.constants.js';
import type { RoleRepository } from '../repositories/role.repository.js';
import { RoleService } from './role.service.js';

describe('RoleService', () => {
  function createService() {
    const mocks = {
      findPage: vi.fn(),
      findAllActive: vi.fn(),
      findActiveById: vi.fn(),
      createRole: vi.fn(),
      updateRole: vi.fn(),
      softDeleteRole: vi.fn(),
      findRolePermissions: vi.fn(),
      replaceRolePermissions: vi.fn(),
      getUserRolesAndPermissionKeys: vi.fn(),
    };

    const roleRepository = {
      findPage: mocks.findPage,
      findAllActive: mocks.findAllActive,
      findActiveById: mocks.findActiveById,
      createRole: mocks.createRole,
      updateRole: mocks.updateRole,
      softDeleteRole: mocks.softDeleteRole,
      findRolePermissions: mocks.findRolePermissions,
      replaceRolePermissions: mocks.replaceRolePermissions,
    } as unknown as RoleRepository;

    const authService = {
      getUserRolesAndPermissionKeys: mocks.getUserRolesAndPermissionKeys,
    } as unknown as AuthService;

    return {
      service: new RoleService(roleRepository, authService),
      mocks,
    };
  }

  it('findAllForSelector 仅放行持有 roleInfo:getListByPage 或 userRoleInfo:saveRoleData 的操作者', async () => {
    const { service, mocks } = createService();
    mocks.findAllActive.mockResolvedValue([{ id: 1, role_name: 'admin' }]);

    mocks.getUserRolesAndPermissionKeys.mockResolvedValueOnce({
      roles: ['user_admin'],
      permissionKeys: ['userRoleInfo:saveRoleData'],
    });
    await expect(service.findAllForSelector(10)).resolves.toEqual([
      { id: 1, role_name: 'admin' },
    ]);

    mocks.getUserRolesAndPermissionKeys.mockResolvedValueOnce({
      roles: ['buyer'],
      permissionKeys: ['productInfo:getListByPage'],
    });
    await expect(service.findAllForSelector(20)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('update 空请求体抛出 400，不存在抛出 404', async () => {
    const { service, mocks } = createService();
    await expect(service.update(3, {}, 1)).rejects.toThrow(BadRequestException);

    mocks.updateRole.mockResolvedValueOnce(null);
    await expect(
      service.update(99, { role_name: '新角色' }, 1),
    ).rejects.toThrow(NotFoundException);
  });

  it('remove 禁止删除默认买家角色 id=2 并返回 409', async () => {
    const { service, mocks } = createService();
    await expect(service.remove(DEFAULT_BUYER_ROLE_ID, 1)).rejects.toThrow(
      ConflictException,
    );
    expect(mocks.softDeleteRole).not.toHaveBeenCalled();
  });

  it('replaceRolePermissions 自动去重权限 ID 后调用仓储', async () => {
    const { service, mocks } = createService();
    mocks.replaceRolePermissions.mockResolvedValue({
      role_id: 3,
      permission_ids: [1, 2],
      permissions: [],
    });

    await service.replaceRolePermissions(3, { permission_ids: [2, 1, 2] }, 1);
    expect(mocks.replaceRolePermissions).toHaveBeenCalledWith(3, [2, 1], 1);
  });
});
