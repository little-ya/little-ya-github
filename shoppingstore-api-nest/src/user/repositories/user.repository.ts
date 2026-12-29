import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AccountLockService } from '../../auth/account-lock.service.js';
import type { SafeUserDto } from '../../auth/dto/auth-response.dto.js';
import { Prisma } from '../../generated/prisma/client.js';
import { NESTED_LOCKED_TX_OPTIONS } from '../../prisma/advisory-lock.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { UserRoleSummaryDto } from '../dto/user-response.dto.js';
import { DEFAULT_BUYER_ROLE_ID } from '../user.constants.js';

export interface AdminUserRecord extends SafeUserDto {
  roles: UserRoleSummaryDto[];
  create_at: Date;
  update_at: Date | null;
}

export interface UserPasswordRecord {
  id: number;
  account: string;
  password: string;
}

export interface UserResetCandidate {
  id: number;
  account: string;
  nick_name: string;
  email: string;
}

export interface PasswordResetTokenCandidate {
  id: number;
  admin_id: number;
}

export interface FindUserPageParams {
  page: number;
  pageSize: number;
  account?: string;
  telephone?: string;
}

export interface SelfProfilePatchFields {
  nick_name?: string;
  telephone?: string;
  email?: string;
  avatar?: string;
}

export interface AdminUserPatchFields extends SelfProfilePatchFields {
  account?: string;
}

export interface CreateAdminUserInput {
  account: string;
  passwordHash: string;
  nick_name: string;
  avatar: string;
  telephone: string;
  email: string;
  roleIds?: number[];
  operatorId: number;
}

export interface UpdateAdminUserInput {
  userId: number;
  patch: AdminUserPatchFields;
  operatorId: number;
}

const SAFE_USER_SELECT = {
  id: true,
  account: true,
  nick_name: true,
  avatar: true,
  telephone: true,
  email: true,
} as const;

const ADMIN_USER_SELECT = {
  ...SAFE_USER_SELECT,
  create_at: true,
  update_at: true,
} as const;

const SELF_PATCHABLE_KEYS: ReadonlyArray<keyof SelfProfilePatchFields> = [
  'nick_name',
  'telephone',
  'email',
  'avatar',
];

const ADMIN_PATCHABLE_KEYS: ReadonlyArray<keyof AdminUserPatchFields> = [
  'account',
  'nick_name',
  'telephone',
  'email',
  'avatar',
];

export function pickDefinedSelfProfileFields(
  source: SelfProfilePatchFields,
): SelfProfilePatchFields {
  const picked: SelfProfilePatchFields = {};
  for (const key of SELF_PATCHABLE_KEYS) {
    const value = source[key];
    if (value !== undefined) {
      picked[key] = value;
    }
  }
  return picked;
}

export function pickDefinedAdminUserFields(
  source: AdminUserPatchFields,
): AdminUserPatchFields {
  const picked: AdminUserPatchFields = {};
  for (const key of ADMIN_PATCHABLE_KEYS) {
    const value = source[key];
    if (value !== undefined) {
      picked[key] = value;
    }
  }
  return picked;
}

@Injectable()
export class UserRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountLockService: AccountLockService,
  ) {}

  async findPage(params: FindUserPageParams): Promise<{
    items: AdminUserRecord[];
    total: number;
  }> {
    const where: Prisma.user_infoWhereInput = {
      is_del: false,
      ...(params.account ? { account: { contains: params.account } } : {}),
      ...(params.telephone
        ? { telephone: { contains: params.telephone } }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.user_info.findMany({
        where,
        select: ADMIN_USER_SELECT,
        orderBy: { id: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      this.prisma.user_info.count({ where }),
    ]);

    if (rows.length === 0) {
      return { items: [], total };
    }

    const rolesByUserId = await this.findActiveRolesMapByUserIds(
      rows.map((row) => row.id),
    );

    const items: AdminUserRecord[] = rows.map((row) => ({
      ...row,
      roles: rolesByUserId.get(row.id) ?? [],
    }));

    return { items, total };
  }

  async findAdminDetailById(userId: number): Promise<AdminUserRecord | null> {
    const user = await this.prisma.user_info.findFirst({
      where: { id: userId, is_del: false },
      select: ADMIN_USER_SELECT,
    });
    if (!user) {
      return null;
    }

    const rolesByUserId = await this.findActiveRolesMapByUserIds([user.id]);
    return {
      ...user,
      roles: rolesByUserId.get(user.id) ?? [],
    };
  }

  findActiveWithPasswordById(
    userId: number,
  ): Promise<UserPasswordRecord | null> {
    return this.prisma.user_info.findFirst({
      where: { id: userId, is_del: false },
      select: {
        id: true,
        account: true,
        password: true,
      },
    });
  }

  findActiveForPasswordResetByAccount(
    account: string,
  ): Promise<UserResetCandidate | null> {
    return this.prisma.user_info.findFirst({
      where: { account, is_del: false },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        account: true,
        nick_name: true,
        email: true,
      },
    });
  }

  updateSelfProfile(
    userId: number,
    patch: SelfProfilePatchFields,
  ): Promise<SafeUserDto> {
    return this.prisma.$transaction(
      async (tx) => {
        const active = await this.lockActiveUser(tx, userId);
        if (!active) {
          throw new UnauthorizedException('用户不存在或已被禁用');
        }

        const previousEmail =
          patch.email !== undefined
            ? (
                await tx.user_info.findFirst({
                  where: { id: userId, is_del: false },
                  select: { email: true },
                })
              )?.email
            : undefined;

        const updated = await tx.user_info.updateMany({
          where: { id: userId, is_del: false },
          data: {
            ...patch,
            updated_by: userId,
          },
        });
        if (updated.count === 0) {
          throw new UnauthorizedException('用户不存在或已被禁用');
        }

        if (patch.email !== undefined && previousEmail !== patch.email) {
          // 换绑或清空邮箱时立即作废发往旧邮箱的未使用重置令牌
          await tx.forget_admin_password.updateMany({
            where: { admin_id: userId, is_del: false },
            data: {
              is_del: true,
              deleted_by: userId,
            },
          });
        }

        const record = await tx.user_info.findFirst({
          where: { id: userId, is_del: false },
          select: SAFE_USER_SELECT,
        });
        if (!record) {
          throw new UnauthorizedException('用户不存在或已被禁用');
        }
        return record;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async updatePasswordAndRevokeResetTokens(
    userId: number,
    expectedPasswordHash: string,
    passwordHash: string,
  ): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const active = await this.lockActiveUser(tx, userId);
        if (!active) {
          throw new UnauthorizedException('用户不存在或已被禁用');
        }

        // CAS 校验原密码哈希仍匹配，防止事务外验密后被并发密码重置/改密覆盖
        const updated = await tx.user_info.updateMany({
          where: {
            id: userId,
            is_del: false,
            password: expectedPasswordHash,
          },
          data: {
            password: passwordHash,
            updated_by: userId,
          },
        });
        if (updated.count === 0) {
          throw new ConflictException('密码状态已变更，请重试');
        }

        await tx.forget_admin_password.updateMany({
          where: { admin_id: userId, is_del: false },
          data: {
            is_del: true,
            deleted_by: userId,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  issuePasswordResetToken(
    userId: number,
    expectedEmail: string,
    tokenHash: string,
  ): Promise<{ id: number } | null> {
    const now = new Date();
    return this.prisma.$transaction(
      async (tx) => {
        const active = await this.lockActiveUser(tx, userId);
        if (!active) {
          return null;
        }

        // 持锁复核当前绑定邮箱未在并发换绑中被修改
        const current = await tx.user_info.findFirst({
          where: { id: userId, is_del: false },
          select: { email: true },
        });
        if (!current || current.email.trim() !== expectedEmail) {
          return null;
        }

        // 匿名找回密码无登录上下文，审计操作人留 null，目标归属由 admin_id 记录
        await tx.forget_admin_password.updateMany({
          where: { admin_id: userId, is_del: false },
          data: {
            is_del: true,
            deleted_by: null,
          },
        });

        const created = await tx.forget_admin_password.create({
          data: {
            admin_id: userId,
            random_temp: tokenHash,
            create_at: now,
            is_del: false,
            created_by: null,
          },
          select: { id: true },
        });
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async revokePasswordResetTokenById(tokenId: number): Promise<void> {
    await this.prisma.forget_admin_password.updateMany({
      where: { id: tokenId, is_del: false },
      data: {
        is_del: true,
        deleted_by: null,
      },
    });
  }

  async findActivePasswordResetCandidate(
    tokenHash: string,
    ttlMs: number,
  ): Promise<PasswordResetTokenCandidate | null> {
    const candidate = await this.prisma.forget_admin_password.findFirst({
      where: {
        random_temp: tokenHash,
        is_del: false,
        user_info: { is_del: false },
      },
      orderBy: { id: 'desc' },
      select: { id: true, admin_id: true, create_at: true },
    });
    if (!candidate) {
      return null;
    }
    const createdAtMs = new Date(candidate.create_at).getTime();
    if (!Number.isFinite(createdAtMs) || Date.now() - createdAtMs > ttlMs) {
      return null;
    }
    return { id: candidate.id, admin_id: candidate.admin_id };
  }

  async consumePasswordResetTokenAndUpdatePassword(
    tokenHash: string,
    newPasswordHash: string,
    ttlMs: number,
    precheckedCandidate?: PasswordResetTokenCandidate,
  ): Promise<void> {
    const candidate =
      precheckedCandidate ??
      (await this.prisma.forget_admin_password.findFirst({
        where: { random_temp: tokenHash, is_del: false },
        orderBy: { id: 'desc' },
        select: { id: true, admin_id: true },
      }));
    if (!candidate) {
      throw new BadRequestException('重置令牌无效或已过期');
    }

    await this.prisma.$transaction(
      async (tx) => {
        // 统一按 user_info -> forget_admin_password 同向锁序，防止与 request 并发死锁
        const activeUser = await this.lockActiveUser(tx, candidate.admin_id);
        if (!activeUser) {
          throw new BadRequestException('重置令牌无效或已过期');
        }

        const lockedTokens = await tx.$queryRaw<
          Array<{ id: number; create_at: Date | string }>
        >`
          SELECT id, create_at
          FROM forget_admin_password
          WHERE id = ${candidate.id} AND random_temp = ${tokenHash} AND is_del = 0
          FOR UPDATE
        `;
        if (lockedTokens.length === 0) {
          throw new BadRequestException('重置令牌无效或已过期');
        }

        const createdAtMs = new Date(lockedTokens[0].create_at).getTime();
        if (!Number.isFinite(createdAtMs) || Date.now() - createdAtMs > ttlMs) {
          throw new BadRequestException('重置令牌无效或已过期');
        }

        // 匿名重置密码无登录上下文，审计操作人留 null
        await tx.forget_admin_password.updateMany({
          where: { admin_id: candidate.admin_id, is_del: false },
          data: {
            is_del: true,
            deleted_by: null,
          },
        });

        const updated = await tx.user_info.updateMany({
          where: { id: candidate.admin_id, is_del: false },
          data: {
            password: newPasswordHash,
            updated_by: null,
          },
        });
        if (updated.count === 0) {
          throw new BadRequestException('重置令牌无效或已过期');
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  createByAdmin(input: CreateAdminUserInput): Promise<AdminUserRecord> {
    const now = new Date();
    const uniqueRoleIds =
      input.roleIds !== undefined ? [...new Set(input.roleIds)] : undefined;

    return this.accountLockService.withAccountLock(input.account, () =>
      this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.user_info.findFirst({
            where: { account: input.account, is_del: false },
            select: { id: true },
          });
          if (existing) {
            throw new ConflictException('账号已存在');
          }

          let rolesToAssign: UserRoleSummaryDto[] = [];
          if (uniqueRoleIds !== undefined) {
            if (uniqueRoleIds.length > 0) {
              // 以 FOR SHARE 按 id ASC 锁定目标角色，与并发 DELETE /admin/roles/:id 的 FOR UPDATE 互斥
              rolesToAssign = await this.lockActiveRolesForShare(
                tx,
                uniqueRoleIds,
              );
              if (rolesToAssign.length !== uniqueRoleIds.length) {
                throw new BadRequestException('存在无效或已删除的角色 ID');
              }
            }
          } else {
            rolesToAssign = await this.lockActiveRolesForShare(tx, [
              DEFAULT_BUYER_ROLE_ID,
            ]);
          }

          const created = await tx.user_info.create({
            data: {
              account: input.account,
              password: input.passwordHash,
              nick_name: input.nick_name,
              avatar: input.avatar,
              telephone: input.telephone,
              email: input.email,
              create_at: now,
              is_del: false,
              created_by: input.operatorId,
            },
            select: ADMIN_USER_SELECT,
          });

          if (rolesToAssign.length > 0) {
            await tx.user_role_info.createMany({
              data: rolesToAssign.map((role) => ({
                user_id: created.id,
                role_id: role.id,
                create_at: now,
                is_del: false,
                created_by: input.operatorId,
              })),
            });
          }

          return {
            ...created,
            roles: rolesToAssign,
          };
        },
        NESTED_LOCKED_TX_OPTIONS,
      ),
    );
  }

  async updateByAdmin(input: UpdateAdminUserInput): Promise<AdminUserRecord> {
    const executeUpdate = (): Promise<AdminUserRecord> =>
      this.prisma.$transaction(
        async (tx) => {
          const active = await this.lockActiveUser(tx, input.userId);
          if (!active) {
            throw new NotFoundException('用户不存在');
          }

          if (input.patch.account !== undefined) {
            const conflict = await tx.user_info.findFirst({
              where: {
                account: input.patch.account,
                is_del: false,
                id: { not: input.userId },
              },
              select: { id: true },
            });
            if (conflict) {
              throw new ConflictException('账号已存在');
            }
          }

          const previousEmail =
            input.patch.email !== undefined
              ? (
                  await tx.user_info.findFirst({
                    where: { id: input.userId, is_del: false },
                    select: { email: true },
                  })
                )?.email
              : undefined;

          const updated = await tx.user_info.updateMany({
            where: { id: input.userId, is_del: false },
            data: {
              ...input.patch,
              updated_by: input.operatorId,
            },
          });
          if (updated.count === 0) {
            throw new NotFoundException('用户不存在');
          }

          if (
            input.patch.email !== undefined &&
            previousEmail !== input.patch.email
          ) {
            // 管理员修改或清空用户邮箱时同步作废发往旧邮箱的未使用重置令牌
            await tx.forget_admin_password.updateMany({
              where: { admin_id: input.userId, is_del: false },
              data: {
                is_del: true,
                deleted_by: input.operatorId,
              },
            });
          }

          const user = await tx.user_info.findFirst({
            where: { id: input.userId, is_del: false },
            select: ADMIN_USER_SELECT,
          });
          if (!user) {
            throw new NotFoundException('用户不存在');
          }

          const rolesByUserId = await this.findActiveRolesMapByUserIds(
            [user.id],
            tx,
          );
          return {
            ...user,
            roles: rolesByUserId.get(user.id) ?? [],
          };
        },
        input.patch.account !== undefined
          ? NESTED_LOCKED_TX_OPTIONS
          : { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );

    if (input.patch.account !== undefined) {
      return this.accountLockService.withAccountLock(
        input.patch.account,
        executeUpdate,
      );
    }

    return executeUpdate();
  }

  softDeleteByAdmin(
    targetUserId: number,
    operatorId: number,
  ): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        const active = await this.lockActiveUser(tx, targetUserId);
        if (!active) {
          return false;
        }

        const result = await tx.user_info.updateMany({
          where: { id: targetUserId, is_del: false },
          data: {
            is_del: true,
            deleted_by: operatorId,
          },
        });
        if (result.count === 0) {
          return false;
        }

        await tx.user_role_info.updateMany({
          where: { user_id: targetUserId, is_del: false },
          data: {
            is_del: true,
            deleted_by: operatorId,
          },
        });

        await tx.forget_admin_password.updateMany({
          where: { admin_id: targetUserId, is_del: false },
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

  async findActiveUserRoles(
    targetUserId: number,
  ): Promise<UserRoleSummaryDto[]> {
    const user = await this.prisma.user_info.findFirst({
      where: { id: targetUserId, is_del: false },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    const rolesByUserId = await this.findActiveRolesMapByUserIds([user.id]);
    return rolesByUserId.get(user.id) ?? [];
  }

  replaceUserRoles(
    targetUserId: number,
    uniqueRoleIds: number[],
    operatorId: number,
  ): Promise<UserRoleSummaryDto[]> {
    const now = new Date();
    return this.prisma.$transaction(
      async (tx) => {
        const active = await this.lockActiveUser(tx, targetUserId);
        if (!active) {
          throw new NotFoundException('用户不存在');
        }

        // 以 FOR SHARE 按 id ASC 锁定目标角色，与并发 DELETE /admin/roles/:id 的 FOR UPDATE 互斥
        const validRoles: UserRoleSummaryDto[] =
          uniqueRoleIds.length > 0
            ? await this.lockActiveRolesForShare(tx, uniqueRoleIds)
            : [];
        if (validRoles.length !== uniqueRoleIds.length) {
          throw new BadRequestException('存在无效或已删除的角色 ID');
        }

        const existingLinks = await tx.user_role_info.findMany({
          where: { user_id: targetUserId, is_del: false },
          select: { id: true, role_id: true },
          orderBy: { id: 'asc' },
        });

        const targetRoleIdSet = new Set(uniqueRoleIds);
        const keptRoleIds = new Set<number>();
        const idsToSoftDelete: number[] = [];

        for (const link of existingLinks) {
          if (
            targetRoleIdSet.has(link.role_id) &&
            !keptRoleIds.has(link.role_id)
          ) {
            keptRoleIds.add(link.role_id);
          } else {
            // 移除不再拥有的角色，并一并清理历史可能存在的重复有效关联行
            idsToSoftDelete.push(link.id);
          }
        }

        const roleIdsToInsert = uniqueRoleIds.filter(
          (roleId) => !keptRoleIds.has(roleId),
        );

        if (idsToSoftDelete.length > 0) {
          await tx.user_role_info.updateMany({
            where: { id: { in: idsToSoftDelete }, is_del: false },
            data: {
              is_del: true,
              deleted_by: operatorId,
            },
          });
        }

        if (roleIdsToInsert.length > 0) {
          await tx.user_role_info.createMany({
            data: roleIdsToInsert.map((roleId) => ({
              user_id: targetUserId,
              role_id: roleId,
              create_at: now,
              is_del: false,
              created_by: operatorId,
            })),
          });
        }

        return validRoles;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async findActiveRolesMapByUserIds(
    userIds: number[],
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<Map<number, UserRoleSummaryDto[]>> {
    const links = await client.user_role_info.findMany({
      where: {
        user_id: { in: userIds },
        is_del: false,
        role_info: { is_del: false },
      },
      select: {
        user_id: true,
        role_info: {
          select: {
            id: true,
            role_name: true,
          },
        },
      },
      orderBy: [{ role_id: 'asc' }, { id: 'asc' }],
    });

    const rolesMap = new Map<number, UserRoleSummaryDto[]>();
    const seenByUser = new Map<number, Set<number>>();

    for (const link of links) {
      const role = link.role_info;
      if (!role) continue;
      let seen = seenByUser.get(link.user_id);
      if (!seen) {
        seen = new Set<number>();
        seenByUser.set(link.user_id, seen);
      }
      if (seen.has(role.id)) {
        continue;
      }
      seen.add(role.id);

      let list = rolesMap.get(link.user_id);
      if (!list) {
        list = [];
        rolesMap.set(link.user_id, list);
      }
      list.push({ id: role.id, role_name: role.role_name });
    }

    return rolesMap;
  }

  private async lockActiveUser(
    tx: Prisma.TransactionClient,
    userId: number,
  ): Promise<boolean> {
    const users = await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id FROM user_info WHERE id = ${userId} AND is_del = 0 FOR UPDATE
    `;
    return users.length > 0;
  }

  private async lockActiveRolesForShare(
    tx: Prisma.TransactionClient,
    roleIds: number[],
  ): Promise<UserRoleSummaryDto[]> {
    const sortedIds = [...new Set(roleIds)].sort((a, b) => a - b);
    if (sortedIds.length === 0) {
      return [];
    }
    const rows = await tx.$queryRaw<
      Array<{ id: number | bigint; role_name: string }>
    >(
      Prisma.sql`
        SELECT id, role_name
        FROM role_info
        WHERE id IN (${Prisma.join(sortedIds)}) AND is_del = 0
        ORDER BY id ASC
        FOR SHARE
      `,
    );
    return rows.map((row) => ({
      id: Number(row.id),
      role_name: row.role_name,
    }));
  }
}
