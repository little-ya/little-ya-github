import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  mapUniqueWriteError,
  UNIQUE_WRITE_TX_OPTIONS,
  withAnchorRowLockedTransaction,
} from '../../prisma/transaction-lock.util.js';
import {
  PERMISSION_DELETE_PROTECTED_KEYS,
  PERMISSION_UPDATE_PROTECTED_KEYS,
  ROLE_ASSIGN_PROTECTED_KEY,
} from '../rbac.constants.js';

export interface PermissionRecord {
  id: number;
  permission_name: string;
  permission_type: number;
  permission_key: string;
  icon: string | null;
  route_path: string | null;
  component_path: string | null;
  parent_id: number;
  sort: number;
  marks: string | null;
  create_at: Date;
  update_at: Date | null;
}

export interface CreatePermissionInput {
  permission_name: string;
  permission_type: number;
  permission_key: string;
  parent_id: number;
  sort: number;
  icon: string | null;
  route_path: string | null;
  component_path: string | null;
  marks: string | null;
  operatorId: number;
}

export interface UpdatePermissionPatch {
  permission_name?: string;
  permission_type?: number;
  permission_key?: string;
  parent_id?: number;
  sort?: number;
  icon?: string | null;
  route_path?: string | null;
  component_path?: string | null;
  marks?: string | null;
}

const PERMISSION_SELECT = {
  id: true,
  permission_name: true,
  permission_type: true,
  permission_key: true,
  icon: true,
  route_path: true,
  component_path: true,
  parent_id: true,
  sort: true,
  marks: true,
  create_at: true,
  update_at: true,
} as const;

@Injectable()
export class PermissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAllActive(): Promise<PermissionRecord[]> {
    return this.prisma.permission_info.findMany({
      where: { is_del: false },
      select: PERMISSION_SELECT,
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    });
  }

  findActiveById(id: number): Promise<PermissionRecord | null> {
    return this.prisma.permission_info.findFirst({
      where: { id, is_del: false },
      select: PERMISSION_SELECT,
    });
  }

  createPermission(input: CreatePermissionInput): Promise<PermissionRecord> {
    return withAnchorRowLockedTransaction(
      this.prisma,
      {
        table: 'permission_info',
        duplicateMessage: '权限标识已存在',
        busyMessage: '权限操作请求处理中，请稍后重试',
      },
      async (tx) => {
        // 锚点行（MIN(id)）已锁定 FOR UPDATE，此处按 id ASC 共享锁校验父权限存在且互斥于并发删除
        if (input.parent_id > 0) {
          const lockedParent = await tx.$queryRaw<
            Array<{ id: number | bigint }>
          >`
            SELECT id FROM permission_info WHERE id = ${input.parent_id} AND is_del = 0 FOR SHARE
          `;
          if (lockedParent.length === 0) {
            throw new BadRequestException('父权限不存在');
          }
        }

        const duplicate = await tx.permission_info.findFirst({
          where: {
            permission_key: input.permission_key,
            is_del: false,
          },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException('权限标识已存在');
        }

        return tx.permission_info.create({
          data: {
            permission_name: input.permission_name,
            permission_type: input.permission_type,
            permission_key: input.permission_key,
            parent_id: input.parent_id,
            sort: input.sort,
            icon: input.icon,
            route_path: input.route_path,
            component_path: input.component_path,
            marks: input.marks,
            create_at: new Date(),
            is_del: false,
            created_by: input.operatorId,
          },
          select: PERMISSION_SELECT,
        });
      },
    );
  }

  async updatePermission(input: {
    id: number;
    patch: UpdatePermissionPatch;
    operatorId: number;
  }): Promise<PermissionRecord | null> {
    const { id, patch, operatorId } = input;
    const isUpdatingKey = patch.permission_key !== undefined;
    const isReparenting = patch.parent_id !== undefined && patch.parent_id > 0;

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // 严格遵循全局锁序：user_info(operatorId) -> permission_info(id ASC)
          if (isUpdatingKey) {
            await this.lockActiveOperator(tx, operatorId);
          }

          let currentPermissionKey: string;

          if (isReparenting || isUpdatingKey) {
            // 按 id ASC 锁定全表（含最小 id 锚点行，即使软删亦纳入）以同时保障：
            // 1) 与 createPermission 锚点行锁严格互斥，杜绝改名并发写重；
            // 2) 并发改父级防环与双管理员改名受保护权限防自锁；
            // 3) 与并发 PUT /admin/roles/:id/permissions (FOR SHARE) 互斥，确保已绑定权限改名鉴权无竞态
            const lockedRows = await tx.$queryRaw<
              Array<{
                id: number | bigint;
                parent_id: number | bigint;
                permission_key: string;
                is_del?: boolean | number | bigint;
              }>
            >`
              SELECT id, parent_id, permission_key, is_del
              FROM permission_info
              ORDER BY id ASC
              FOR UPDATE
            `;

            const parentMap = new Map<number, number>();
            const keyMap = new Map<number, string>();
            for (const row of lockedRows) {
              if (row.is_del) {
                continue;
              }
              const rowId = Number(row.id);
              parentMap.set(rowId, Number(row.parent_id));
              keyMap.set(rowId, row.permission_key);
            }

            if (!keyMap.has(id)) {
              return null;
            }
            currentPermissionKey = keyMap.get(id)!;

            if (isReparenting) {
              if (patch.parent_id === id) {
                throw new BadRequestException(
                  '不能将权限设置为自身或子权限的下级',
                );
              }
              if (!parentMap.has(patch.parent_id!)) {
                throw new BadRequestException('父权限不存在');
              }

              let cursor: number | undefined = patch.parent_id;
              const visited = new Set<number>();
              while (cursor !== undefined && cursor !== 0) {
                if (cursor === id) {
                  throw new BadRequestException(
                    '不能将权限设置为自身或子权限的下级',
                  );
                }
                if (visited.has(cursor)) {
                  // 兼容历史库中与目标节点无关的异常环，避免死循环
                  break;
                }
                visited.add(cursor);
                cursor = parentMap.get(cursor);
              }
            }
          } else {
            const lockedRows = await tx.$queryRaw<
              Array<{ id: number | bigint; permission_key: string }>
            >`
              SELECT id, permission_key
              FROM permission_info
              WHERE id = ${id} AND is_del = 0
              FOR UPDATE
            `;
            const targetRow = lockedRows.find((row) => Number(row.id) === id);
            if (!targetRow) {
              return null;
            }
            currentPermissionKey = targetRow.permission_key;
          }

          if (
            patch.permission_key !== undefined &&
            patch.permission_key !== currentPermissionKey
          ) {
            // 越权防护：权限已被有效角色绑定时，修改 permission_key 会直接改变既有角色的实际授权能力，
            // 必须额外校验操作者同时持有角色授权权限（rolePermissionInfo:savePermission）
            await this.assertOperatorCanRenameBoundPermission(
              tx,
              operatorId,
              id,
            );

            // 仅当原样回传未修改的 permission_key 时跳过判重（兼容历史重复脏数据编辑其他字段）；
            // 一旦字节发生变化，一律交给 MySQL 自身 utf8mb4_general_ci 排序规则判重，避免组合变音符漏检
            const duplicate = await tx.permission_info.findFirst({
              where: {
                permission_key: patch.permission_key,
                is_del: false,
                id: { not: id },
              },
              select: { id: true },
            });
            if (duplicate) {
              throw new ConflictException('权限标识已存在');
            }

            if (
              (PERMISSION_UPDATE_PROTECTED_KEYS as readonly string[]).includes(
                currentPermissionKey,
              )
            ) {
              await this.assertPermissionChangeWillNotSelfLock(
                tx,
                operatorId,
                id,
                currentPermissionKey,
                '不能修改当前登录账号依赖的管理权限标识',
              );
            }
          }

          const updated = await tx.permission_info.updateMany({
            where: { id, is_del: false },
            data: {
              ...patch,
              updated_by: operatorId,
            },
          });
          if (updated.count === 0) {
            return null;
          }

          return tx.permission_info.findFirst({
            where: { id, is_del: false },
            select: PERMISSION_SELECT,
          });
        },
        isUpdatingKey
          ? UNIQUE_WRITE_TX_OPTIONS
          : { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      mapUniqueWriteError(
        error,
        '权限标识已存在',
        '权限操作请求处理中，请稍后重试',
      );
    }
  }

  softDeletePermission(
    permissionId: number,
    operatorId: number,
  ): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveOperator(tx, operatorId);

        // 按 id ASC 锁定目标权限及全部受保护权限行，防止双管理员并发删除两条同名受保护权限导致双双失权
        const lockedRows = await tx.$queryRaw<
          Array<{ id: number | bigint; permission_key: string }>
        >(
          Prisma.sql`
            SELECT id, permission_key
            FROM permission_info
            WHERE is_del = 0
              AND (id = ${permissionId} OR permission_key IN (${Prisma.join([...PERMISSION_DELETE_PROTECTED_KEYS])}))
            ORDER BY id ASC
            FOR UPDATE
          `,
        );
        const targetRow = lockedRows.find(
          (row) => Number(row.id) === permissionId,
        );
        if (!targetRow) {
          return false;
        }
        const targetKey = targetRow.permission_key;

        // 显式排除 id === parent_id，兼容历史库中自引用脏数据可被正常删除清理
        const childCount = await tx.permission_info.count({
          where: {
            parent_id: permissionId,
            is_del: false,
            id: { not: permissionId },
          },
        });
        if (childCount > 0) {
          throw new ConflictException('该权限下存在未删除的子权限，无法删除');
        }

        if (
          (PERMISSION_DELETE_PROTECTED_KEYS as readonly string[]).includes(
            targetKey,
          )
        ) {
          await this.assertPermissionChangeWillNotSelfLock(
            tx,
            operatorId,
            permissionId,
            targetKey,
            '不能删除当前登录账号依赖的管理权限',
          );
        }

        const deleted = await tx.permission_info.updateMany({
          where: { id: permissionId, is_del: false },
          data: {
            is_del: true,
            deleted_by: operatorId,
          },
        });
        if (deleted.count === 0) {
          return false;
        }

        await tx.role_permission_info.updateMany({
          where: { permission_id: permissionId, is_del: false },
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

  private async assertOperatorCanRenameBoundPermission(
    tx: Prisma.TransactionClient,
    operatorId: number,
    targetPermissionId: number,
  ): Promise<void> {
    const activeBinding = await tx.role_permission_info.findFirst({
      where: {
        permission_id: targetPermissionId,
        is_del: false,
        role_info: { is_del: false },
      },
      select: { id: true },
    });
    if (!activeBinding) {
      return;
    }

    const userRoleLinks = await tx.user_role_info.findMany({
      where: {
        user_id: operatorId,
        is_del: false,
        role_info: { is_del: false },
      },
      select: { role_id: true },
    });
    const operatorRoleIds = [...new Set(userRoleLinks.map((l) => l.role_id))];
    if (operatorRoleIds.length === 0) {
      throw new ForbiddenException('修改已绑定角色的权限标识需要角色授权权限');
    }

    const assignPerms = await tx.role_permission_info.findMany({
      where: {
        role_id: { in: operatorRoleIds },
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
    const hasAssignPermission = assignPerms.some(
      (item) =>
        item.permission_info?.permission_key === ROLE_ASSIGN_PROTECTED_KEY,
    );
    if (!hasAssignPermission) {
      throw new ForbiddenException('修改已绑定角色的权限标识需要角色授权权限');
    }
  }

  private async assertPermissionChangeWillNotSelfLock(
    tx: Prisma.TransactionClient,
    operatorId: number,
    targetPermissionId: number,
    protectedKey: string,
    conflictMessage: string,
  ): Promise<void> {
    const userRoleLinks = await tx.user_role_info.findMany({
      where: {
        user_id: operatorId,
        is_del: false,
        role_info: { is_del: false },
      },
      select: { role_id: true },
    });
    const operatorRoleIds = [...new Set(userRoleLinks.map((l) => l.role_id))];
    if (operatorRoleIds.length === 0) {
      return;
    }

    const matchingPerms = await tx.role_permission_info.findMany({
      where: {
        role_id: { in: operatorRoleIds },
        is_del: false,
        permission_info: {
          is_del: false,
          permission_key: protectedKey,
        },
      },
      select: {
        permission_id: true,
        permission_info: { select: { permission_key: true } },
      },
    });

    // 在应用层按精确大小写过滤（对齐 PermissionsGuard 的 Set.has 语义）
    const exactMatches = matchingPerms.filter(
      (item) => item.permission_info?.permission_key === protectedKey,
    );
    const usesTargetPermission = exactMatches.some(
      (item) => item.permission_id === targetPermissionId,
    );
    if (!usesTargetPermission) {
      return;
    }

    const hasAlternativePermission = exactMatches.some(
      (item) => item.permission_id !== targetPermissionId,
    );
    if (!hasAlternativePermission) {
      throw new ConflictException(conflictMessage);
    }
  }
}
