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

const ACTIVE_ROLE_PERMISSION_WHERE = {
  is_del: false,
  permission_info: { is_del: false },
} as const;

// 锁等待 3s，远小于承载会话锁的 10s 事务超时，避免触碰 Prisma 默认 5s 超时
const REGISTER_LOCK_TIMEOUT_SECONDS = 3;
const REGISTER_LOCK_TX_TIMEOUT_MS = 10_000;
// 限制同时占用锁会话的并发数，确保连接池始终保留空闲连接给自动提交读写
const MAX_CONCURRENT_REGISTER_LOCKS = 4;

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
  private readonly accountLocks = new Map<string, Promise<void>>();
  private activeLockHolders = 0;
  private readonly lockWaitQueue: Array<() => void> = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    const account = dto.account.trim();
    // 先完成耗时 bcrypt 计算，避免在数据库锁内持有连接
    const passwordHash = await this.passwordService.hash(dto.password);

    const created = await this.withAccountRegistrationLock(account, () =>
      this.createAccountWithAdvisoryLock(account, dto, passwordHash),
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

  private async createAccountWithAdvisoryLock(
    account: string,
    dto: RegisterDto,
    passwordHash: string,
  ): Promise<SafeUserDto> {
    const lockKey = buildRegisterLockKey(account);

    try {
      return await this.prisma.$transaction(
        async (lockTx) => {
          const lockRows = await lockTx.$queryRaw<
            Array<{ locked: number | bigint | null }>
          >`
            SELECT GET_LOCK(${lockKey}, ${REGISTER_LOCK_TIMEOUT_SECONDS}) AS locked
          `;
          if (Number(lockRows[0]?.locked) !== 1) {
            throw new ConflictException('账号注册请求处理中，请稍后重试');
          }

          try {
            // 在独立自动提交连接上完成判重与插入，确保 INSERT 提交后再释放 GET_LOCK，消除 MVCC 竞态
            const existing = await this.prisma.user_info.findFirst({
              where: { account, is_del: false },
              select: { id: true },
            });
            if (existing) {
              throw new ConflictException('账号已存在');
            }

            return await this.prisma.user_info.create({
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
            try {
              await lockTx.$queryRaw`SELECT RELEASE_LOCK(${lockKey})`;
            } catch (releaseError) {
              this.logger.warn(
                `Failed to release registration lock ${lockKey}: ${
                  releaseError instanceof Error
                    ? releaseError.message
                    : String(releaseError)
                }`,
              );
            }
          }
        },
        { timeout: REGISTER_LOCK_TX_TIMEOUT_MS },
      );
    } catch (error) {
      if (isPrismaUniqueError(error)) {
        throw new ConflictException('账号已存在');
      }
      throw error;
    }
  }

  private async withAccountRegistrationLock<T>(
    account: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const prev = this.accountLocks.get(account) ?? Promise.resolve();
    let releaseAccount!: () => void;
    const next = new Promise<void>((resolve) => {
      releaseAccount = resolve;
    });
    const tail = prev.then(() => next);
    this.accountLocks.set(account, tail);

    await prev;
    await this.acquireLockSlot();
    try {
      return await fn();
    } finally {
      this.releaseLockSlot();
      releaseAccount();
      if (this.accountLocks.get(account) === tail) {
        this.accountLocks.delete(account);
      }
    }
  }

  private async acquireLockSlot(): Promise<void> {
    if (this.activeLockHolders < MAX_CONCURRENT_REGISTER_LOCKS) {
      this.activeLockHolders += 1;
      return;
    }
    // 槽位由 releaseLockSlot 直接交接给队首等待者，避免微任务间隙被插队
    await new Promise<void>((resolve) => {
      this.lockWaitQueue.push(resolve);
    });
  }

  private releaseLockSlot(): void {
    const nextWaiter = this.lockWaitQueue.shift();
    if (nextWaiter) {
      nextWaiter();
      return;
    }
    this.activeLockHolders -= 1;
  }

  private async signToken(userId: number, account: string): Promise<string> {
    const payload: JwtPayload = { sub: userId, account };
    return this.jwtService.signAsync(payload);
  }
}
