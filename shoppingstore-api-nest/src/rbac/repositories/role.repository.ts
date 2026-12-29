import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { NESTED_LOCKED_TX_OPTIONS } from '../../prisma/advisory-lock.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  RolePermissionsResponseDto,
  RolePermissionSummaryDto,
  RoleSummaryDto,
} from '../dto/role-response.dto.js';
import {
  ROLE_ASSIGN_PROTECTED_KEY,
  ROLE_DELETE_PROTECTED_KEYS,
} from '../rbac.constants.js';
import { RbacLockService } from './rbac-lock.service.js';

export interface RoleRecord {
  id: number;
  role_name: string;
  create_at: Date;
  update_at: Date | null;
}

export interface RolePageFilter {
  page: number;
  pageSize: number;
  role_name?: string;
}

const ROLE_SELECT = {
  id: true,
  role_name: true,
  create_at: true,
  update_at: true,
} as const;

interface RawPermissionRow {
  id: number | bigint;
  permission_name: string;
  permission_key: string;
  permission_type: number | bigint;
}

@Injectable()
export class RoleRepository {
  private readonly rbacLock: RbacLockService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() rbacLock?: RbacLockService,
  ) {
    this.rbacLock = rbacLock ?? new RbacLockService(prisma);
  }

  async findPage(
    filter: RolePageFilter,
  ): Promise<{ items: RoleRecord[]; total: number }> {
    const where: Prisma.role_infoWhereInput = {
      is_del: false,
      ...(filter.role_name
        ? { role_name: { contains: filter.role_name } }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.role_info.count({ where }),
      this.prisma.role_info.findMany({
        where,
        select: ROLE_SELECT,
        orderBy: { id: 'asc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
    ]);

    return { items, total };
  }

  findAllActive(): Promise<RoleSummaryDto[]> {
    return this.prisma.role_info.findMany({
      where: { is_del: false },
      select: { id: true, role_name: true },
      orderBy: { id: 'asc' },
    });
  }

  findActiveById(id: number): Promise<RoleRecord | null> {
    return this.prisma.role_info.findFirst({
      where: { id, is_del: false },
      select: ROLE_SELECT,
    });
  }

  createRole(input: {
    role_name: string;
    operatorId: number;
  }): Promise<RoleRecord> {
    return this.rbacLock.withRoleNameLock(input.role_name, async () => {
      const existing = await this.prisma.role_info.findFirst({
        where: { role_name: input.role_name, is_del: false },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException('角色名称已存在');
      }

      return this.prisma.role_info.create({
        data: {
          role_name: input.role_name,
          create_at: new Date(),
          is_del: false,
          created_by: input.operatorId,
        },
        select: ROLE_SELECT,
      });
    });
  }

  updateRole(input: {
    id: number;
    role_name: string;
    operatorId: number;
  }): Promise<RoleRecord | null> {
    return this.rbacLock.withRoleNameLock(input.role_name, () =>
      this.prisma.$transaction(
        async (tx) => {
          const locked = await this.lockActiveRole(tx, input.id);
          if (!locked) {
            return null;
          }

          const duplicate = await tx.role_info.findFirst({
            where: {
              role_name: input.role_name,
              is_del: false,
              id: { not: input.id },
            },
            select: { id: true },
          });
          if (duplicate) {
            throw new ConflictException('角色名称已存在');
          }

          const updated = await tx.role_info.updateMany({
            where: { id: input.id, is_del: false },
            data: {
              role_name: input.role_name,
              updated_by: input.operatorId,
            },
          });
          if (updated.count === 0) {
            return null;
          }

          return tx.role_info.findFirst({
            where: { id: input.id, is_del: false },
            select: ROLE_SELECT,
          });
        },
        NESTED_LOCKED_TX_OPTIONS,
      ),
    );
  }

  softDeleteRole(roleId: number, operatorId: number): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveOperator(tx, operatorId);

        const locked = await this.lockActiveRole(tx, roleId);
        if (!locked) {
          return false;
        }

        const operatorRoleIds = await this.findActiveOperatorRoleIds(
          tx,
          operatorId,
        );
        if (operatorRoleIds.includes(roleId)) {
          await this.assertRoleDeletionWillNotSelfLock(
            tx,
            operatorRoleIds,
            roleId,
          );
        }

        const deleted = await tx.role_info.updateMany({
          where: { id: roleId, is_del: false },
          data: {
            is_del: true,
            deleted_by: operatorId,
          },
        });
        if (deleted.count === 0) {
          return false;
        }

        await tx.user_role_info.updateMany({
          where: { role_id: roleId, is_del: false },
          data: {
            is_del: true,
            deleted_by: operatorId,
          },
        });

        await tx.role_permission_info.updateMany({
          where: { role_id: roleId, is_del: false },
          data: {
            is_del: true,
            deleted_by: operatorId,
          },
        });

        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async findRolePermissions(
    roleId: number,
  ): Promise<RolePermissionsResponseDto> {
    const role = await this.prisma.role_info.findFirst({
      where: { id: roleId, is_del: false },
      select: { id: true },
    });
    if (!role) {
      throw new NotFoundException('角色不存在');
    }

    const links = await this.prisma.role_permission_info.findMany({
      where: {
        role_id: roleId,
        is_del: false,
        permission_info: { is_del: false },
      },
      select: {
        permission_info: {
          select: {
            id: true,
            permission_name: true,
            permission_key: true,
            permission_type: true,
          },
        },
      },
      orderBy: [{ permission_id: 'asc' }, { id: 'asc' }],
    });

    const seen = new Set<number>();
    const permissions: RolePermissionSummaryDto[] = [];

    for (const link of links) {
      const perm = link.permission_info;
      if (!perm || seen.has(perm.id)) {
        continue;
      }
      seen.add(perm.id);
      permissions.push({
        id: perm.id,
        permission_name: perm.permission_name,
        permission_key: perm.permission_key,
        permission_type: perm.permission_type,
      });
    }

    return {
      role_id: roleId,
      permission_ids: permissions.map((item) => item.id),
      permissions,
    };
  }

  replaceRolePermissions(
    roleId: number,
    uniquePermissionIds: number[],
    operatorId: number,
  ): Promise<RolePermissionsResponseDto> {
    const sortedPermissionIds = [...uniquePermissionIds].sort((a, b) => a - b);
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveOperator(tx, operatorId);

        const locked = await this.lockActiveRole(tx, roleId);
        if (!locked) {
          throw new NotFoundException('角色不存在');
        }

        const validPermissions = await this.lockActivePermissionsForShare(
          tx,
          sortedPermissionIds,
        );
        if (validPermissions.length !== sortedPermissionIds.length) {
          throw new BadRequestException('存在无效或已删除的权限 ID');
        }

        const operatorRoleIds = await this.findActiveOperatorRoleIds(
          tx,
          operatorId,
        );
        if (operatorRoleIds.includes(roleId)) {
          await this.assertPermissionReplacementWillNotSelfLock(
            tx,
            operatorRoleIds,
            roleId,
            validPermissions,
          );
        }

        const existingLinks = await tx.role_permission_info.findMany({
          where: { role_id: roleId, is_del: false },
          select: { id: true, permission_id: true },
          orderBy: { id: 'asc' },
        });

        const targetPermissionIdSet = new Set(sortedPermissionIds);
        const keptPermissionIds = new Set<number>();
        const idsToSoftDelete: number[] = [];

        for (const link of existingLinks) {
          if (
            targetPermissionIdSet.has(link.permission_id) &&
            !keptPermissionIds.has(link.permission_id)
          ) {
            keptPermissionIds.add(link.permission_id);
          } else {
            // 移除不再拥有的权限，并一并清理历史可能存在的重复有效关联行
            idsToSoftDelete.push(link.id);
          }
        }

        const permissionIdsToInsert = sortedPermissionIds.filter(
          (permissionId) => !keptPermissionIds.has(permissionId),
        );

        if (idsToSoftDelete.length > 0) {
          await tx.role_permission_info.updateMany({
            where: { id: { in: idsToSoftDelete }, is_del: false },
            data: {
              is_del: true,
              deleted_by: operatorId,
            },
          });
        }

        if (permissionIdsToInsert.length > 0) {
          await tx.role_permission_info.createMany({
            data: permissionIdsToInsert.map((permissionId) => ({
              role_id: roleId,
              permission_id: permissionId,
              create_at: now,
              is_del: false,
              created_by: operatorId,
            })),
          });
        }

        return {
          role_id: roleId,
          permission_ids: validPermissions.map((item) => item.id),
          permissions: validPermissions,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async lockActiveOperator(
    tx: Prisma.TransactionClient,
    operatorId: number,
  ): Promise<void> {
    const users = await tx.$queryRaw<Array<{ id: number | bigint }>>`
      SELECT id FROM user_info WHERE id = ${operatorId} AND is_del = 0 FOR UPDATE
    `;
    if (users.length === 0) {
      throw new UnauthorizedException('用户不存在或已被禁用');
    }
  }

  private async lockActiveRole(
    tx: Prisma.TransactionClient,
    roleId: number,
  ): Promise<boolean> {
    const roles = await tx.$queryRaw<Array<{ id: number | bigint }>>`
      SELECT id FROM role_info WHERE id = ${roleId} AND is_del = 0 FOR UPDATE
    `;
    return roles.length > 0;
  }

  private async lockActivePermissionsForShare(
    tx: Prisma.TransactionClient,
    sortedPermissionIds: number[],
  ): Promise<RolePermissionSummaryDto[]> {
    if (sortedPermissionIds.length === 0) {
      return [];
    }
    const rows = await tx.$queryRaw<RawPermissionRow[]>(
      Prisma.sql`
        SELECT id, permission_name, permission_key, permission_type
        FROM permission_info
        WHERE id IN (${Prisma.join(sortedPermissionIds)}) AND is_del = 0
        ORDER BY id ASC
        FOR SHARE
      `,
    );
    return rows.map((row) => ({
      id: Number(row.id),
      permission_name: row.permission_name,
      permission_key: row.permission_key,
      permission_type: Number(row.permission_type),
    }));
  }

  private async findActiveOperatorRoleIds(
    tx: Prisma.TransactionClient,
    operatorId: number,
  ): Promise<number[]> {
    const links = await tx.user_role_info.findMany({
      where: {
        user_id: operatorId,
        is_del: false,
        role_info: { is_del: false },
      },
      select: { role_id: true },
    });
    return [...new Set(links.map((link) => link.role_id))];
  }

  private async assertRoleDeletionWillNotSelfLock(
    tx: Prisma.TransactionClient,
    operatorRoleIds: number[],
    deletingRoleId: number,
  ): Promise<void> {
    const rolePerms = await tx.role_permission_info.findMany({
      where: {
        role_id: { in: operatorRoleIds },
        is_del: false,
        permission_info: { is_del: false },
      },
      select: {
        role_id: true,
        permission_info: {
          select: { permission_key: true },
        },
      },
    });

    const beforeKeys = new Set<string>();
    const afterKeys = new Set<string>();

    for (const rp of rolePerms) {
      const key = rp.permission_info?.permission_key;
      if (!key) continue;
      beforeKeys.add(key);
      if (rp.role_id !== deletingRoleId) {
        afterKeys.add(key);
      }
    }

    for (const protectedKey of ROLE_DELETE_PROTECTED_KEYS) {
      if (beforeKeys.has(protectedKey) && !afterKeys.has(protectedKey)) {
        throw new ConflictException(
          '不能删除会导致当前登录账号失去管理权限的角色',
        );
      }
    }
  }

  private async assertPermissionReplacementWillNotSelfLock(
    tx: Prisma.TransactionClient,
    operatorRoleIds: number[],
    targetRoleId: number,
    nextPermissions: RolePermissionSummaryDto[],
  ): Promise<void> {
    const nextRoleHasProtectedKey = nextPermissions.some(
      (perm) => perm.permission_key === ROLE_ASSIGN_PROTECTED_KEY,
    );
    if (nextRoleHasProtectedKey) {
      return;
    }

    const otherRoleIds = operatorRoleIds.filter((id) => id !== targetRoleId);
    if (otherRoleIds.length > 0) {
      const otherLinks = await tx.role_permission_info.findMany({
        where: {
          role_id: { in: otherRoleIds },
          is_del: false,
          permission_info: {
            is_del: false,
            permission_key: ROLE_ASSIGN_PROTECTED_KEY,
          },
        },
        select: {
          permission_info: { select: { permission_key: true } },
        },
      });
      const stillHasExactKey = otherLinks.some(
        (link) =>
          link.permission_info?.permission_key === ROLE_ASSIGN_PROTECTED_KEY,
      );
      if (stillHasExactKey) {
        return;
      }
    }

    throw new ConflictException('不能移除当前登录账号依赖的权限分配权限');
  }
}
