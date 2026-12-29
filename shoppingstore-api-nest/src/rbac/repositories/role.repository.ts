import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { withAnchorRowLockedTransaction } from '../../prisma/transaction-lock.util.js';
import type {
  RolePermissionsResponseDto,
  RolePermissionSummaryDto,
  RoleSummaryDto,
} from '../dto/role-response.dto.js';
import {
  ROLE_ASSIGN_PROTECTED_KEY,
  ROLE_DELETE_PROTECTED_KEYS,
} from '../rbac.constants.js';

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
  constructor(private readonly prisma: PrismaService) {}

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
    return withAnchorRowLockedTransaction(
      this.prisma,
      {
        table: 'role_info',
        duplicateMessage: '角色名称已存在',
        busyMessage: '角色操作请求处理中，请稍后重试',
      },
      async (tx) => {
        const existing = await tx.role_info.findFirst({
          where: { role_name: input.role_name, is_del: false },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException('角色名称已存在');
        }

        return tx.role_info.create({
          data: {
            role_name: input.role_name,
            create_at: new Date(),
            is_del: false,
            created_by: input.operatorId,
          },
          select: ROLE_SELECT,
        });
      },
    );
  }

  updateRole(input: {
    id: number;
    role_name: string;
    operatorId: number;
  }): Promise<RoleRecord | null> {
    return withAnchorRowLockedTransaction(
      this.prisma,
      {
        table: 'role_info',
        duplicateMessage: '角色名称已存在',
        busyMessage: '角色操作请求处理中，请稍后重试',
      },
      async (tx) => {
        // 锚点行（MIN(id)）已先锁定，此处按 id ASC 继续锁定目标行，与删除/授权事务同向无死锁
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
    );
  }

  softDeleteRole(roleId: number, operatorId: number): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveOperator(tx, operatorId);

        const { targetExists, currentOperatorRoleIds } =
          await this.lockRoleAndOperatorRolesForSelfLock(
            tx,
            roleId,
            operatorId,
          );
        if (!targetExists) {
          return false;
        }

        if (currentOperatorRoleIds.includes(roleId)) {
          // 沿 user_info -> role_info(id ASC) -> permission_info(id ASC) 同向锁序锁定受保护权限行，
          // 防止并发删除/改名受保护权限行与删角色之间出现跨表写偏斜
          await this.lockProtectedPermissionsForShare(
            tx,
            ROLE_DELETE_PROTECTED_KEYS,
          );
          await this.assertRoleDeletionWillNotSelfLock(
            tx,
            currentOperatorRoleIds,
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
    // 使用 RepeatableRead 一致性快照事务，避免角色存在性校验与权限列表查询之间并发软删导致返回 200 + 空数组
    return this.prisma.$transaction(
      async (tx) => {
        const role = await tx.role_info.findFirst({
          where: { id: roleId, is_del: false },
          select: { id: true },
        });
        if (!role) {
          throw new NotFoundException('角色不存在');
        }

        const links = await tx.role_permission_info.findMany({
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
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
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

        const { targetExists, currentOperatorRoleIds } =
          await this.lockRoleAndOperatorRolesForSelfLock(
            tx,
            roleId,
            operatorId,
          );
        if (!targetExists) {
          throw new NotFoundException('角色不存在');
        }

        const operatorStillHoldsTarget =
          currentOperatorRoleIds.includes(roleId);
        const validPermissions = await this.lockActivePermissionsForShare(
          tx,
          sortedPermissionIds,
          operatorStillHoldsTarget ? [ROLE_ASSIGN_PROTECTED_KEY] : [],
        );
        if (validPermissions.length !== sortedPermissionIds.length) {
          throw new BadRequestException('存在无效或已删除的权限 ID');
        }

        if (operatorStillHoldsTarget) {
          await this.assertPermissionReplacementWillNotSelfLock(
            tx,
            currentOperatorRoleIds,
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
    const lockedIds = await this.lockActiveRolesForUpdate(tx, [roleId]);
    return lockedIds.includes(roleId);
  }

  private async lockActiveRolesForUpdate(
    tx: Prisma.TransactionClient,
    sortedRoleIds: number[],
  ): Promise<number[]> {
    if (sortedRoleIds.length === 0) {
      return [];
    }
    const roles = await tx.$queryRaw<Array<{ id: number | bigint }>>(
      Prisma.sql`
        SELECT id
        FROM role_info
        WHERE id IN (${Prisma.join(sortedRoleIds)}) AND is_del = 0
        ORDER BY id ASC
        FOR UPDATE
      `,
    );
    return roles.map((row) => Number(row.id));
  }

  private async lockRoleAndOperatorRolesForSelfLock(
    tx: Prisma.TransactionClient,
    targetRoleId: number,
    operatorId: number,
  ): Promise<{ targetExists: boolean; currentOperatorRoleIds: number[] }> {
    const initialOperatorRoleIds = await this.findActiveOperatorRoleIds(
      tx,
      operatorId,
    );
    const operatorHoldsTarget = initialOperatorRoleIds.includes(targetRoleId);
    // 若操作者持有目标角色，按 id ASC 一次性锁定其全部有效角色，防止双管理员并发修改共享角色导致双方失权
    const roleIdsToLock = operatorHoldsTarget
      ? [...new Set([...initialOperatorRoleIds, targetRoleId])].sort(
          (a, b) => a - b,
        )
      : [targetRoleId];

    const lockedRoleIds = await this.lockActiveRolesForUpdate(
      tx,
      roleIdsToLock,
    );
    if (!lockedRoleIds.includes(targetRoleId)) {
      return { targetExists: false, currentOperatorRoleIds: [] };
    }

    if (!operatorHoldsTarget) {
      return { targetExists: true, currentOperatorRoleIds: [] };
    }

    // 锁后重读最新已提交绑定，确保 ReadCommitted 下可见其他已提交管理员事务的变更
    const currentOperatorRoleIds = (
      await this.findActiveOperatorRoleIds(tx, operatorId)
    ).filter((id) => lockedRoleIds.includes(id));

    return { targetExists: true, currentOperatorRoleIds };
  }

  private async lockActivePermissionsForShare(
    tx: Prisma.TransactionClient,
    sortedPermissionIds: number[],
    protectedKeys: readonly string[] = [],
  ): Promise<RolePermissionSummaryDto[]> {
    if (sortedPermissionIds.length === 0 && protectedKeys.length === 0) {
      return [];
    }

    const conditions: Prisma.Sql[] = [];
    if (sortedPermissionIds.length > 0) {
      conditions.push(Prisma.sql`id IN (${Prisma.join(sortedPermissionIds)})`);
    }
    if (protectedKeys.length > 0) {
      conditions.push(
        Prisma.sql`permission_key IN (${Prisma.join([...protectedKeys])})`,
      );
    }

    const rows = await tx.$queryRaw<RawPermissionRow[]>(
      Prisma.sql`
        SELECT id, permission_name, permission_key, permission_type
        FROM permission_info
        WHERE is_del = 0 AND (${Prisma.join(conditions, ' OR ')})
        ORDER BY id ASC
        FOR SHARE
      `,
    );

    const requestedSet = new Set(sortedPermissionIds);
    return rows
      .map((row) => ({
        id: Number(row.id),
        permission_name: row.permission_name,
        permission_key: row.permission_key,
        permission_type: Number(row.permission_type),
      }))
      .filter((row) => requestedSet.has(row.id));
  }

  private async lockProtectedPermissionsForShare(
    tx: Prisma.TransactionClient,
    protectedKeys: readonly string[],
  ): Promise<void> {
    if (protectedKeys.length === 0) {
      return;
    }
    await tx.$queryRaw<Array<{ id: number | bigint }>>(
      Prisma.sql`
        SELECT id
        FROM permission_info
        WHERE is_del = 0 AND permission_key IN (${Prisma.join([...protectedKeys])})
        ORDER BY id ASC
        FOR SHARE
      `,
    );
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
