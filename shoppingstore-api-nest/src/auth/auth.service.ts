import {
  ConflictException,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NESTED_LOCKED_TX_OPTIONS } from '../prisma/advisory-lock.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccountLockService } from './account-lock.service.js';
import type {
  LoginResponseDto,
  ProfileResponseDto,
  RegisterResponseDto,
  SafeUserDto,
} from './dto/auth-response.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';
import type {
  AuthenticatedUser,
  JwtPayload,
} from './types/auth-user.interface.js';
import {
  buildPermissionTree,
  type PermissionRow,
  type PermissionTreeNode,
} from './utils/build-permission-tree.js';

export interface UserAccess {
  roles: string[];
  permissionKeys: string[];
  permissionTree: PermissionTreeNode[];
}

export interface UserRolesAndPermissionKeys {
  roles: string[];
  permissionKeys: string[];
}

interface UserRecord {
  id: number;
  account: string;
  password: string;
  nick_name: string;
  avatar: string;
  telephone: string;
  email: string;
}

const SAFE_USER_SELECT = {
  id: true,
  account: true,
  nick_name: true,
  avatar: true,
  telephone: true,
  email: true,
} as const;

const ACTIVE_ROLE_PERMISSION_WHERE = {
  is_del: false,
  permission_info: { is_del: false },
} as const;

function activeUserRoleWhere(userId: number) {
  return {
    user_id: userId,
    is_del: false,
    role_info: { is_del: false },
  } as const;
}

function toSafeUser(user: Omit<UserRecord, 'password'>): SafeUserDto {
  return {
    id: user.id,
    account: user.account,
    nick_name: user.nick_name,
    avatar: user.avatar,
    telephone: user.telephone,
    email: user.email,
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accountLockService: AccountLockService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly jwtService: JwtService,
    @Optional() accountLockService?: AccountLockService,
  ) {
    this.accountLockService =
      accountLockService ?? new AccountLockService(prisma);
  }

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    const account = dto.account.trim();
    // 先完成耗时 bcrypt 计算，避免在数据库锁内持有连接
    const passwordHash = await this.passwordService.hash(dto.password);

    const created = await this.accountLockService.withAccountLock(
      account,
      () =>
        this.prisma.$transaction(
          async (tx) => {
            // 在受控超时事务内完成判重与插入，确保提交/回滚完成后再释放命名锁
            const existing = await tx.user_info.findFirst({
              where: { account, is_del: false },
              select: { id: true },
            });
            if (existing) {
              throw new ConflictException('账号已存在');
            }

            return tx.user_info.create({
              data: {
                account,
                password: passwordHash,
                nick_name: dto.nick_name?.trim() || account,
                avatar: dto.avatar?.trim() ?? '',
                telephone: dto.telephone?.trim() ?? '',
                email: dto.email?.trim() ?? '',
                create_at: new Date(),
              },
              select: SAFE_USER_SELECT,
            });
          },
          NESTED_LOCKED_TX_OPTIONS,
        ),
    );

    const accessToken = await this.signToken(created.id, created.account);
    return {
      accessToken,
      user: toSafeUser(created),
    };
  }

  async login(dto: LoginDto): Promise<LoginResponseDto> {
    const account = dto.account.trim();
    const user = await this.prisma.user_info.findFirst({
      where: { account, is_del: false },
      orderBy: { id: 'asc' },
    });
    if (!user) {
      throw new UnauthorizedException('账号或密码错误');
    }

    const { valid, needsUpgrade } = await this.passwordService.verify(
      dto.password,
      user.password,
    );
    if (!valid) {
      throw new UnauthorizedException('账号或密码错误');
    }

    if (needsUpgrade) {
      try {
        const upgradedHash = await this.passwordService.hash(dto.password);
        // CAS 校验原密码哈希未变且账号仍有效，避免并发改密/重置密码被延迟回写的旧密码哈希覆盖
        await this.prisma.user_info.updateMany({
          where: {
            id: user.id,
            is_del: false,
            password: user.password,
          },
          data: { password: upgradedHash },
        });
      } catch (error) {
        this.logger.error(
          `Failed to lazily upgrade password hash for user ${user.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    const [accessToken, access] = await Promise.all([
      this.signToken(user.id, user.account),
      this.getUserAccess(user.id),
    ]);

    return {
      accessToken,
      user: toSafeUser(user),
      ...access,
    };
  }

  async getProfile(userId: number): Promise<ProfileResponseDto> {
    const user = await this.prisma.user_info.findFirst({
      where: { id: userId, is_del: false },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      throw new UnauthorizedException('用户不存在或已被禁用');
    }

    const access = await this.getUserAccess(user.id);
    return {
      user: toSafeUser(user),
      ...access,
    };
  }

  async validateActiveUser(userId: number): Promise<AuthenticatedUser | null> {
    const user = await this.prisma.user_info.findFirst({
      where: { id: userId, is_del: false },
      select: { id: true, account: true },
    });
    if (!user) {
      return null;
    }
    return { userId: user.id, account: user.account };
  }

  async getUserRolesAndPermissionKeys(
    userId: number,
  ): Promise<UserRolesAndPermissionKeys> {
    const roleLinks = await this.prisma.user_role_info.findMany({
      where: activeUserRoleWhere(userId),
      select: {
        role_info: {
          select: {
            role_name: true,
            role_permission_info: {
              where: ACTIVE_ROLE_PERMISSION_WHERE,
              select: {
                permission_info: {
                  select: {
                    permission_key: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const roleSet = new Set<string>();
    const permissionKeySet = new Set<string>();

    for (const link of roleLinks) {
      const role = link.role_info;
      if (!role) continue;
      if (role.role_name) {
        roleSet.add(role.role_name);
      }
      for (const rp of role.role_permission_info) {
        const key = rp.permission_info?.permission_key;
        if (key) {
          permissionKeySet.add(key);
        }
      }
    }

    return {
      roles: [...roleSet],
      permissionKeys: [...permissionKeySet],
    };
  }

  async getUserAccess(userId: number): Promise<UserAccess> {
    const roleLinks = await this.prisma.user_role_info.findMany({
      where: activeUserRoleWhere(userId),
      select: {
        role_info: {
          select: {
            role_name: true,
            role_permission_info: {
              where: ACTIVE_ROLE_PERMISSION_WHERE,
              select: {
                permission_info: {
                  select: {
                    id: true,
                    permission_name: true,
                    permission_type: true,
                    permission_key: true,
                    icon: true,
                    route_path: true,
                    component_path: true,
                    parent_id: true,
                    sort: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const roleSet = new Set<string>();
    const permissionKeySet = new Set<string>();
    const permissionRowsById = new Map<number, PermissionRow>();

    for (const link of roleLinks) {
      const role = link.role_info;
      if (!role) continue;
      if (role.role_name) {
        roleSet.add(role.role_name);
      }

      for (const rp of role.role_permission_info) {
        const perm = rp.permission_info;
        if (!perm) continue;
        if (!permissionRowsById.has(perm.id)) {
          permissionRowsById.set(perm.id, {
            id: perm.id,
            permission_name: perm.permission_name,
            permission_type: perm.permission_type,
            permission_key: perm.permission_key,
            icon: perm.icon,
            route_path: perm.route_path,
            component_path: perm.component_path,
            parent_id: perm.parent_id,
            sort: perm.sort,
          });
        }
        if (perm.permission_key) {
          permissionKeySet.add(perm.permission_key);
        }
      }
    }

    return {
      roles: [...roleSet],
      permissionKeys: [...permissionKeySet],
      permissionTree: buildPermissionTree([...permissionRowsById.values()]),
    };
  }

  private async signToken(userId: number, account: string): Promise<string> {
    const payload: JwtPayload = { sub: userId, account };
    return this.jwtService.signAsync(payload);
  }
}
