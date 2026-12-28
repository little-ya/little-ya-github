import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { AuthService } from '../../auth/auth.service.js';
import type { SafeUserDto } from '../../auth/dto/auth-response.dto.js';
import { PasswordService } from '../../auth/password.service.js';
import { buildPaginatedResult } from '../../common/dto/paginated-response.dto.js';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
} from '../../common/dto/pagination-query.dto.js';
import { validateImageFile } from '../../common/utils/image-file.validator.js';
import { readMailConfig } from '../../mail/mail-config.js';
import { MAIL_SERVICE, type MailService } from '../../mail/mail.interface.js';
import {
  STORAGE_SERVICE,
  type StorageService,
  type StoredFile,
} from '../../storage/storage.interface.js';
import type { AssignUserRolesDto } from '../dto/assign-user-roles.dto.js';
import type { ChangePasswordDto } from '../dto/change-password.dto.js';
import type { ConfirmPasswordResetDto } from '../dto/confirm-password-reset.dto.js';
import type { CreateAdminUserDto } from '../dto/create-admin-user.dto.js';
import type { QueryAdminUserDto } from '../dto/query-admin-user.dto.js';
import type { RequestPasswordResetDto } from '../dto/request-password-reset.dto.js';
import type { UpdateAdminUserDto } from '../dto/update-admin-user.dto.js';
import type { UpdateProfileDto } from '../dto/update-profile.dto.js';
import type {
  AdminUserItemDto,
  AdminUserPageResponseDto,
  AvatarUploadResponseDto,
  DeleteUserResponseDto,
  PasswordResetRequestedResponseDto,
  PasswordUpdatedResponseDto,
  UserRoleSummaryDto,
} from '../dto/user-response.dto.js';
import {
  pickDefinedAdminUserFields,
  pickDefinedSelfProfileFields,
  UserRepository,
} from '../repositories/user.repository.js';
import {
  AVATAR_STORAGE_FOLDER,
  RESET_TOKEN_HASH_LENGTH,
} from '../user.constants.js';

export function hashPasswordResetToken(rawToken: string): string {
  return createHash('sha256')
    .update(rawToken)
    .digest('hex')
    .slice(0, RESET_TOKEN_HASH_LENGTH);
}

const MAX_CONCURRENT_RESET_DISPATCH = 4;
const MAX_QUEUED_RESET_DISPATCH = 200;
const PASSWORD_RESET_SHUTDOWN_TIMEOUT_MS = 5_000;

@Injectable()
export class UserService implements OnModuleDestroy {
  private readonly logger = new Logger(UserService.name);
  private readonly passwordResetUrlBase: string;
  private readonly passwordResetTtlMs: number;
  private readonly pendingResetTasks = new Set<Promise<void>>();
  private readonly resetDispatchQueue: Array<() => Promise<void>> = [];
  private activeResetDispatches = 0;
  private isShuttingDown = false;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly passwordService: PasswordService,
    private readonly authService: AuthService,
    @Inject(STORAGE_SERVICE) private readonly storageService: StorageService,
    @Inject(MAIL_SERVICE) private readonly mailService: MailService,
    configService: ConfigService,
  ) {
    const mailConfig = readMailConfig(configService);
    this.passwordResetUrlBase = mailConfig.passwordResetUrlBase;
    this.passwordResetTtlMs = mailConfig.passwordResetTtlMs;
  }

  async updateProfile(
    userId: number,
    dto: UpdateProfileDto,
  ): Promise<SafeUserDto> {
    const patch = pickDefinedSelfProfileFields(dto);
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }
    return this.userRepository.updateSelfProfile(userId, patch);
  }

  async uploadSelfAvatar(
    userId: number,
    file: Express.Multer.File | undefined,
  ): Promise<SafeUserDto> {
    if (!file) {
      throw new BadRequestException('请上传头像图片');
    }
    const meta = validateImageFile(file);
    const stored = await this.storageService.save({
      buffer: file.buffer,
      extension: meta.extension,
      mimeType: meta.mimeType,
      folder: AVATAR_STORAGE_FOLDER,
    });

    try {
      return await this.userRepository.updateSelfProfile(userId, {
        avatar: stored.url,
      });
    } catch (error) {
      await this.cleanupStoredFile(stored);
      throw error;
    }
  }

  async changePassword(
    userId: number,
    dto: ChangePasswordDto,
  ): Promise<PasswordUpdatedResponseDto> {
    const user = await this.userRepository.findActiveWithPasswordById(userId);
    if (!user) {
      throw new UnauthorizedException('用户不存在或已被禁用');
    }

    const { valid } = await this.passwordService.verify(
      dto.current_password,
      user.password,
    );
    if (!valid) {
      throw new BadRequestException('当前密码不正确');
    }

    if (dto.new_password === dto.current_password) {
      throw new BadRequestException('新密码不能与当前密码相同');
    }

    const newHash = await this.passwordService.hash(dto.new_password);
    // 统一用真实新哈希反验旧密码，兜底防御历史超长密码 72 字节截断及 bcrypt NUL 字节等价等所有哈希等价情形
    const { valid: oldStillMatchesNew } = await this.passwordService.verify(
      dto.current_password,
      newHash,
    );
    if (oldStillMatchesNew) {
      throw new BadRequestException('新密码不能与当前密码相同');
    }

    await this.userRepository.updatePasswordAndRevokeResetTokens(
      userId,
      user.password,
      newHash,
    );
    return { updated: true };
  }

  requestPasswordReset(
    dto: RequestPasswordResetDto,
  ): Promise<PasswordResetRequestedResponseDto> {
    // 统一异步受理并立即返回 200，消除有效/无效账号之间因 DB 写入与 SMTP 握手导致的响应耗时差异
    this.enqueuePasswordResetDispatch(dto.account);
    return Promise.resolve({ accepted: true });
  }

  /** 等待所有已入队的找回密码后台任务完成（用于测试同步或显式全量排空） */
  async flushPendingPasswordResetTasks(): Promise<void> {
    while (
      this.pendingResetTasks.size > 0 ||
      this.resetDispatchQueue.length > 0
    ) {
      if (this.pendingResetTasks.size > 0) {
        await Promise.allSettled(this.pendingResetTasks);
      } else {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    const dropped = this.resetDispatchQueue.length;
    this.resetDispatchQueue.length = 0;
    if (dropped > 0) {
      this.logger.warn(
        `服务关闭中，已丢弃 ${dropped} 条未开始的找回密码派发任务`,
      );
    }

    if (this.pendingResetTasks.size === 0) {
      return;
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled(this.pendingResetTasks),
        new Promise<void>((resolve) => {
          timeoutHandle = setTimeout(
            resolve,
            PASSWORD_RESET_SHUTDOWN_TIMEOUT_MS,
          );
          timeoutHandle.unref();
        }),
      ]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private enqueuePasswordResetDispatch(account: string): void {
    if (this.isShuttingDown) {
      this.logger.warn('服务正在关闭，跳过新的找回密码异步派发请求');
      return;
    }

    if (this.resetDispatchQueue.length >= MAX_QUEUED_RESET_DISPATCH) {
      this.logger.warn(
        `找回密码异步队列已满（${MAX_QUEUED_RESET_DISPATCH}），丢弃本次派发请求`,
      );
      return;
    }

    const job = () => this.executePasswordResetDispatch(account);
    if (this.activeResetDispatches < MAX_CONCURRENT_RESET_DISPATCH) {
      this.startResetDispatch(job);
    } else {
      this.resetDispatchQueue.push(job);
    }
  }

  private startResetDispatch(job: () => Promise<void>): void {
    this.activeResetDispatches += 1;
    const task = Promise.resolve()
      .then(() => job())
      .catch((error: unknown) => {
        this.logger.error(
          `找回密码后台处理异常: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      })
      .finally(() => {
        this.pendingResetTasks.delete(task);
        this.activeResetDispatches -= 1;
        if (!this.isShuttingDown) {
          const nextJob = this.resetDispatchQueue.shift();
          if (nextJob) {
            this.startResetDispatch(nextJob);
          }
        }
      });
    this.pendingResetTasks.add(task);
  }

  private async executePasswordResetDispatch(account: string): Promise<void> {
    const user =
      await this.userRepository.findActiveForPasswordResetByAccount(account);
    if (!user) {
      return;
    }

    const email = user.email.trim();
    if (!email || !isEmail(email)) {
      return;
    }

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashPasswordResetToken(rawToken);
    const issued = await this.userRepository.issuePasswordResetToken(
      user.id,
      email,
      tokenHash,
    );
    if (!issued) {
      return;
    }

    const resetLink = `${this.passwordResetUrlBase}?token=${encodeURIComponent(rawToken)}`;
    const ttlMinutes = Math.max(
      1,
      Math.round(this.passwordResetTtlMs / 60_000),
    );

    try {
      await this.mailService.send({
        to: email,
        subject: 'ShoppingStore 密码重置指引',
        text: [
          `您好 ${user.nick_name || user.account}：`,
          `您正在申请重置账号 ${user.account} 的登录密码，请在 ${ttlMinutes} 分钟内打开下方链接完成设置：`,
          resetLink,
          '如非本人操作，请忽略此邮件。',
        ].join('\n'),
      });
    } catch (error) {
      try {
        await this.userRepository.revokePasswordResetTokenById(issued.id);
      } catch (cleanupError) {
        this.logger.warn(
          `发送重置邮件失败后作废令牌失败 (tokenId=${issued.id}): ${
            cleanupError instanceof Error
              ? cleanupError.message
              : String(cleanupError)
          }`,
        );
      }
      this.logger.error(
        `发送密码重置邮件失败 (userId=${user.id}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async confirmPasswordReset(
    dto: ConfirmPasswordResetDto,
  ): Promise<PasswordUpdatedResponseDto> {
    const tokenHash = hashPasswordResetToken(dto.token);
    // 先无锁预检令牌存在且未过期，避免匿名无效请求触发耗时 bcrypt 计算（CPU 放大）
    const candidate =
      await this.userRepository.findActivePasswordResetCandidate(
        tokenHash,
        this.passwordResetTtlMs,
      );
    if (!candidate) {
      throw new BadRequestException('重置令牌无效或已过期');
    }
    // 在锁外完成耗时 bcrypt 哈希，避免在数据库行锁内占用连接
    const newHash = await this.passwordService.hash(dto.new_password);
    await this.userRepository.consumePasswordResetTokenAndUpdatePassword(
      tokenHash,
      newHash,
      this.passwordResetTtlMs,
      candidate,
    );
    return { updated: true };
  }

  async findAdminPage(
    query: QueryAdminUserDto,
  ): Promise<AdminUserPageResponseDto> {
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const { items, total } = await this.userRepository.findPage({
      page,
      pageSize,
      account: query.account,
      telephone: query.telephone,
    });
    return buildPaginatedResult(items, total, page, pageSize);
  }

  async findAdminById(userId: number): Promise<AdminUserItemDto> {
    const user = await this.userRepository.findAdminDetailById(userId);
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    return user;
  }

  async createAdminUser(
    dto: CreateAdminUserDto,
    operatorId: number,
  ): Promise<AdminUserItemDto> {
    if (dto.role_ids !== undefined) {
      const access =
        await this.authService.getUserRolesAndPermissionKeys(operatorId);
      if (!access.permissionKeys.includes('userRoleInfo:saveRoleData')) {
        throw new ForbiddenException('无访问权限');
      }
    }

    const account = dto.account.trim();
    const passwordHash = await this.passwordService.hash(dto.password);

    return this.userRepository.createByAdmin({
      account,
      passwordHash,
      nick_name: dto.nick_name?.trim() || account,
      avatar: dto.avatar?.trim() ?? '',
      telephone: dto.telephone?.trim() ?? '',
      email: dto.email?.trim() ?? '',
      roleIds: dto.role_ids,
      operatorId,
    });
  }

  async uploadAdminAvatar(
    file: Express.Multer.File | undefined,
  ): Promise<AvatarUploadResponseDto> {
    if (!file) {
      throw new BadRequestException('请上传头像图片');
    }
    const meta = validateImageFile(file);
    const stored = await this.storageService.save({
      buffer: file.buffer,
      extension: meta.extension,
      mimeType: meta.mimeType,
      folder: AVATAR_STORAGE_FOLDER,
    });
    return { url: stored.url };
  }

  async updateAdminUser(
    userId: number,
    dto: UpdateAdminUserDto,
    operatorId: number,
  ): Promise<AdminUserItemDto> {
    const patch = pickDefinedAdminUserFields(dto);
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }
    return this.userRepository.updateByAdmin({
      userId,
      patch,
      operatorId,
    });
  }

  async removeAdminUser(
    targetUserId: number,
    operatorId: number,
  ): Promise<DeleteUserResponseDto> {
    if (targetUserId === operatorId) {
      throw new ConflictException('不能删除当前登录账号');
    }

    const deleted = await this.userRepository.softDeleteByAdmin(
      targetUserId,
      operatorId,
    );
    if (!deleted) {
      throw new NotFoundException('用户不存在');
    }
    return { id: targetUserId, deleted: true };
  }

  findAdminUserRoles(targetUserId: number): Promise<UserRoleSummaryDto[]> {
    return this.userRepository.findActiveUserRoles(targetUserId);
  }

  async replaceAdminUserRoles(
    targetUserId: number,
    dto: AssignUserRolesDto,
    operatorId: number,
  ): Promise<UserRoleSummaryDto[]> {
    const uniqueRoleIds = [...new Set(dto.role_ids)];
    if (targetUserId === operatorId && uniqueRoleIds.length === 0) {
      throw new ConflictException('不能清空当前登录账号的全部角色');
    }
    return this.userRepository.replaceUserRoles(
      targetUserId,
      uniqueRoleIds,
      operatorId,
    );
  }

  private async cleanupStoredFile(stored: StoredFile): Promise<void> {
    try {
      await this.storageService.delete(stored.key);
    } catch (cleanupError) {
      this.logger.warn(
        `头像入库失败后清理文件失败 (${stored.key}): ${
          cleanupError instanceof Error
            ? cleanupError.message
            : String(cleanupError)
        }`,
      );
    }
  }
}
