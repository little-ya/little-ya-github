import { Injectable, Optional } from '@nestjs/common';
import {
  AdvisoryLockService,
  buildAdvisoryLockKey,
  normalizeLockKey,
} from '../../prisma/advisory-lock.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';

export type RbacLockNamespace = 'rbac:role:' | 'rbac:perm:';

export function normalizeRbacKeyForLock(rawKey: string): string {
  return normalizeLockKey(rawKey);
}

export function buildRbacLockKey(
  namespace: RbacLockNamespace,
  rawKey: string,
): string {
  return buildAdvisoryLockKey(namespace, rawKey);
}

@Injectable()
export class RbacLockService {
  private readonly advisoryLock: AdvisoryLockService;

  constructor(
    prisma: PrismaService,
    @Optional() advisoryLock?: AdvisoryLockService,
  ) {
    this.advisoryLock = advisoryLock ?? new AdvisoryLockService(prisma);
  }

  withRoleNameLock<T>(roleName: string, fn: () => Promise<T>): Promise<T> {
    return this.advisoryLock.withLock(
      {
        namespace: 'rbac:role:',
        key: roleName,
        duplicateMessage: '角色名称已存在',
        busyMessage: '角色操作请求处理中，请稍后重试',
      },
      fn,
    );
  }

  withPermissionKeyLock<T>(
    permissionKey: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    return this.advisoryLock.withLock(
      {
        namespace: 'rbac:perm:',
        key: permissionKey,
        duplicateMessage: '权限标识已存在',
        busyMessage: '权限操作请求处理中，请稍后重试',
      },
      fn,
    );
  }
}
