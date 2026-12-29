import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthService } from '../../auth/auth.service.js';
import type { PermissionRepository } from '../repositories/permission.repository.js';
import { PermissionService } from './permission.service.js';

describe('PermissionService', () => {
  function createService() {
    const mocks = {
      findAllActive: vi.fn(),
      findActiveById: vi.fn(),
      createPermission: vi.fn(),
      updatePermission: vi.fn(),
      softDeletePermission: vi.fn(),
      getUserRolesAndPermissionKeys: vi.fn(),
    };

    const permissionRepository = {
      findAllActive: mocks.findAllActive,
      findActiveById: mocks.findActiveById,
      createPermission: mocks.createPermission,
      updatePermission: mocks.updatePermission,
      softDeletePermission: mocks.softDeletePermission,
    } as unknown as PermissionRepository;

    const authService = {
      getUserRolesAndPermissionKeys: mocks.getUserRolesAndPermissionKeys,
    } as unknown as AuthService;

    return {
      service: new PermissionService(permissionRepository, authService),
      mocks,
    };
  }

  it('getTree 支持 permissionInfo:getPermissionTreeData 或 rolePermissionInfo:savePermission 其一放行', async () => {
    const { service, mocks } = createService();
    mocks.findAllActive.mockResolvedValue([
      {
        id: 1,
        permission_name: '系统',
        permission_type: 0,
        permission_key: 'sys',
        icon: 'Setting',
        route_path: null,
        component_path: null,
        parent_id: 0,
        sort: 1,
        marks: 'root',
        create_at: new Date('2026-12-29T00:00:00.000Z'),
        update_at: null,
      },
    ]);

    mocks.getUserRolesAndPermissionKeys.mockResolvedValueOnce({
      roles: ['role_admin'],
      permissionKeys: ['rolePermissionInfo:savePermission'],
    });
    const tree = await service.getTree(10);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe(1);

    mocks.getUserRolesAndPermissionKeys.mockResolvedValueOnce({
      roles: ['buyer'],
      permissionKeys: [],
    });
    await expect(service.getTree(20)).rejects.toThrow(ForbiddenException);
  });

  it('create 将 parent_id 为 null 或 undefined 归一化为 0', async () => {
    const { service, mocks } = createService();
    mocks.createPermission.mockResolvedValue({
      id: 10,
      permission_name: '目录',
      permission_type: 0,
      permission_key: 'dir',
      icon: null,
      route_path: null,
      component_path: null,
      parent_id: 0,
      sort: 0,
      marks: null,
      create_at: new Date('2026-12-29T00:00:00.000Z'),
      update_at: null,
    });

    await service.create(
      {
        permission_name: '目录',
        permission_type: 0,
        permission_key: 'dir',
        parent_id: null,
      },
      1,
    );

    expect(mocks.createPermission).toHaveBeenCalledWith(
      expect.objectContaining({ parent_id: 0, sort: 0, operatorId: 1 }),
    );
  });

  it('update 空请求体抛 400，parent_id=null 归一化为 0，不存在抛 404', async () => {
    const { service, mocks } = createService();
    await expect(service.update(1, {}, 1)).rejects.toThrow(BadRequestException);

    mocks.updatePermission.mockResolvedValueOnce(null);
    await expect(service.update(99, { parent_id: null }, 1)).rejects.toThrow(
      NotFoundException,
    );
    expect(mocks.updatePermission).toHaveBeenCalledWith({
      id: 99,
      patch: { parent_id: 0 },
      operatorId: 1,
    });
  });
});
