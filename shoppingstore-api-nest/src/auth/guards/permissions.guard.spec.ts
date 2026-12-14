import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthService } from '../auth.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { PermissionsGuard } from './permissions.guard.js';

function createContext(user?: {
  userId: number;
  account: string;
}): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  let reflector: Reflector;
  let authService: { getUserRolesAndPermissionKeys: ReturnType<typeof vi.fn> };
  let guard: PermissionsGuard;

  beforeEach(() => {
    reflector = new Reflector();
    authService = {
      getUserRolesAndPermissionKeys: vi.fn(),
    };
    guard = new PermissionsGuard(
      reflector,
      authService as unknown as AuthService,
    );
  });

  it('allows public routes without querying access', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
      key === IS_PUBLIC_KEY ? true : undefined,
    );

    const allowed = await guard.canActivate(createContext());
    expect(allowed).toBe(true);
    expect(authService.getUserRolesAndPermissionKeys).not.toHaveBeenCalled();
  });

  it('allows authenticated routes without @Permissions or @Roles metadata', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

    const allowed = await guard.canActivate(
      createContext({ userId: 1, account: 'zhang' }),
    );
    expect(allowed).toBe(true);
    expect(authService.getUserRolesAndPermissionKeys).not.toHaveBeenCalled();
  });

  it('enforces @Roles with OR semantics and denies missing roles with 403', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
      key === ROLES_KEY ? ['超级管理员', '运营'] : undefined,
    );
    authService.getUserRolesAndPermissionKeys.mockResolvedValue({
      roles: ['运营'],
      permissionKeys: [],
    });

    await expect(
      guard.canActivate(createContext({ userId: 1, account: 'op' })),
    ).resolves.toBe(true);

    authService.getUserRolesAndPermissionKeys.mockResolvedValue({
      roles: ['普通用户'],
      permissionKeys: [],
    });

    await expect(
      guard.canActivate(createContext({ userId: 2, account: 'user' })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('enforces @Permissions with AND semantics and denies missing permissions with 403', async () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
      key === PERMISSIONS_KEY ? ['product:read', 'product:write'] : undefined,
    );
    authService.getUserRolesAndPermissionKeys.mockResolvedValue({
      roles: [],
      permissionKeys: ['product:read', 'product:write', 'order:read'],
    });

    await expect(
      guard.canActivate(createContext({ userId: 1, account: 'admin' })),
    ).resolves.toBe(true);

    authService.getUserRolesAndPermissionKeys.mockResolvedValue({
      roles: [],
      permissionKeys: ['product:read'],
    });

    await expect(
      guard.canActivate(createContext({ userId: 2, account: 'viewer' })),
    ).rejects.toThrow(ForbiddenException);
  });
});
