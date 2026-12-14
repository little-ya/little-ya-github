import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';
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

const REGISTER_LOCK_TIMEOUT_SECONDS = 5;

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

function buildRegisterLockKey(account: string): string {
  const digest = createHash('sha256')
    .update(account)
    .digest('hex')
    .slice(0, 32);
  return `auth:reg:${digest}`;
}

function isPrismaUniqueError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    const account = dto.account.trim();
    // 先完成耗时 bcrypt 计算，避免在数据库锁/事务内持有连接
    const passwordHash = await this.passwordService.hash(dto.password);
    const lockKey = buildRegisterLockKey(account);

    let created: SafeUserDto;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const lockRows = await tx.$queryRaw<
          Array<{ locked: number | bigint | null }>
        >`
          SELECT GET_LOCK(${lockKey}, ${REGISTER_LOCK_TIMEOUT_SECONDS}) AS locked
        `;
        if (Number(lockRows[0]?.locked) !== 1) {
          throw new ConflictException('账号注册请求处理中，请稍后重试');
        }

        try {
          const existing = await tx.user_info.findFirst({
            where: { account, is_del: false },
            select: { id: true },
          });
          if (existing) {
            throw new ConflictException('账号已存在');
          }

          return await tx.user_info.create({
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
        } finally {
          await tx.$queryRaw`SELECT RELEASE_LOCK(${lockKey})`;
        }
      });
    } catch (error) {
      if (isPrismaUniqueError(error)) {
        throw new ConflictException('账号已存在');
      }
      throw error;
    }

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
        await this.prisma.user_info.update({
          where: { id: user.id },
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
      where: {
        user_id: userId,
        is_del: false,
        role_info: { is_del: false },
      },
      select: {
        role_info: {
          select: {
            role_name: true,
            role_permission_info: {
              where: {
                is_del: false,
                permission_info: { is_del: false },
              },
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
      where: {
        user_id: userId,
        is_del: false,
        role_info: { is_del: false },
      },
      select: {
        role_info: {
          select: {
            role_name: true,
            role_permission_info: {
              where: {
                is_del: false,
                permission_info: { is_del: false },
              },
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
