import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from '../auth.service.js';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../types/auth-user.interface.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredPermissions = this.reflector.getAllAndOverride<
      string[] | undefined
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    const requiredRoles = this.reflector.getAllAndOverride<
      string[] | undefined
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);

    const hasPermRequirement =
      Array.isArray(requiredPermissions) && requiredPermissions.length > 0;
    const hasRoleRequirement =
      Array.isArray(requiredRoles) && requiredRoles.length > 0;

    if (!hasPermRequirement && !hasRoleRequirement) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('无访问权限');
    }

    const access = await this.authService.getUserRolesAndPermissionKeys(
      user.userId,
    );

    if (hasRoleRequirement) {
      const roleSet = new Set(access.roles);
      const hasAnyRole = requiredRoles.some((role) => roleSet.has(role));
      if (!hasAnyRole) {
        throw new ForbiddenException('无访问权限');
      }
    }

    if (hasPermRequirement) {
      const permSet = new Set(access.permissionKeys);
      const hasAllPermissions = requiredPermissions.every((perm) =>
        permSet.has(perm),
      );
      if (!hasAllPermissions) {
        throw new ForbiddenException('无访问权限');
      }
    }

    return true;
  }
}
