import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import type { AuthService } from '../../auth/auth.service.js';
import { PasswordService } from '../../auth/password.service.js';
import type { MailService } from '../../mail/mail.interface.js';
import type { StorageService } from '../../storage/storage.interface.js';
import type { UserRepository } from '../repositories/user.repository.js';
import { hashPasswordResetToken, UserService } from './user.service.js';

const PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function createConfig(values: Record<string, string | undefined> = {}) {
  return {
    get: <T>(key: string): T | undefined => values[key] as T | undefined,
  } as unknown as ConfigService;
}

describe('UserService', () => {
  let repository: {
    [K in keyof UserRepository]: ReturnType<typeof vi.fn>;
  };
  let passwordService: PasswordService;
  let authService: {
    getUserRolesAndPermissionKeys: ReturnType<typeof vi.fn>;
  };
  let storageService: {
    save: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let mailService: {
    send: ReturnType<typeof vi.fn>;
  };
  let service: UserService;

  beforeEach(() => {
    repository = {
      findPage: vi.fn(),
      findAdminDetailById: vi.fn(),
      findActiveWithPasswordById: vi.fn(),
      findActiveForPasswordResetByAccount: vi.fn(),
      updateSelfProfile: vi.fn(),
      updatePasswordAndRevokeResetTokens: vi.fn(),
      issuePasswordResetToken: vi.fn(),
      revokePasswordResetTokenById: vi.fn(),
      findActivePasswordResetCandidate: vi.fn(),
      consumePasswordResetTokenAndUpdatePassword: vi.fn(),
      createByAdmin: vi.fn(),
      updateByAdmin: vi.fn(),
      softDeleteByAdmin: vi.fn(),
      findActiveUserRoles: vi.fn(),
      replaceUserRoles: vi.fn(),
    };
    passwordService = new PasswordService();
    authService = {
      getUserRolesAndPermissionKeys: vi.fn().mockResolvedValue({
        roles: ['admin'],
        permissionKeys: ['userInfo:add', 'userRoleInfo:saveRoleData'],
      }),
    };
    storageService = {
      save: vi.fn(),
      delete: vi.fn(),
    };
    mailService = {
      send: vi.fn(),
    };
    service = new UserService(
      repository as unknown as UserRepository,
      passwordService,
      authService as unknown as AuthService,
      storageService as unknown as StorageService,
      mailService as unknown as MailService,
      createConfig(),
    );
  });

  describe('self-service profile and avatar', () => {
    it('rejects empty updateProfile payload', async () => {
      await expect(service.updateProfile(10, {})).rejects.toThrow(
        BadRequestException,
      );
      expect(repository.updateSelfProfile).not.toHaveBeenCalled();
    });

    it('cleans up uploaded avatar file if DB update fails', async () => {
      storageService.save.mockResolvedValue({
        key: 'avatars/2026-12/test.png',
        url: '/uploads/avatars/2026-12/test.png',
      });
      repository.updateSelfProfile.mockRejectedValue(
        new UnauthorizedException('用户不存在或已被禁用'),
      );
      storageService.delete.mockResolvedValue(undefined);

      await expect(
        service.uploadSelfAvatar(10, {
          buffer: PNG_BUFFER,
          mimetype: 'image/png',
        } as Express.Multer.File),
      ).rejects.toThrow(UnauthorizedException);

      expect(storageService.delete).toHaveBeenCalledWith(
        'avatars/2026-12/test.png',
      );
    });
  });

  describe('changePassword', () => {
    it('rejects wrong current password with 400 and rejects identical new password', async () => {
      const currentHash = await passwordService.hash('OldPass123');
      repository.findActiveWithPasswordById.mockResolvedValue({
        id: 10,
        account: 'alice',
        password: currentHash,
      });

      await expect(
        service.changePassword(10, {
          current_password: 'WrongPassword',
          new_password: 'NewPassword123',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.changePassword(10, {
          current_password: 'OldPass123',
          new_password: 'OldPass123',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(
        repository.updatePasswordAndRevokeResetTokens,
      ).not.toHaveBeenCalled();
    });

    it('hashes new password with bcrypt and revokes outstanding reset tokens', async () => {
      const currentHash = await passwordService.hash('OldPass123');
      repository.findActiveWithPasswordById.mockResolvedValue({
        id: 10,
        account: 'alice',
        password: currentHash,
      });
      repository.updatePasswordAndRevokeResetTokens.mockResolvedValue(
        undefined,
      );

      const res = await service.changePassword(10, {
        current_password: 'OldPass123',
        new_password: 'NewPassword123',
      });

      expect(res).toEqual({ updated: true });
      const [calledUserId, expectedHash, newHash] = repository
        .updatePasswordAndRevokeResetTokens.mock.calls[0] as [
        number,
        string,
        string,
      ];
      expect(calledUserId).toBe(10);
      expect(expectedHash).toBe(currentHash);
      expect(newHash).toMatch(/^\$2[aby]\$/);
    });

    it('rejects changing password when old password still verifies against newHash (legacy >72-byte MD5/bcrypt and NUL equivalence)', async () => {
      const prefix72Bytes = '密'.repeat(24);
      const legacy75Bytes = `${prefix72Bytes}码`;
      const samePasswordError = new BadRequestException(
        '新密码不能与当前密码相同',
      );

      // 场景 1：历史超长 MD5 密码尝试改为其前 72 字节
      const legacyMd5 = createHash('md5').update(legacy75Bytes).digest('hex');
      repository.findActiveWithPasswordById.mockResolvedValueOnce({
        id: 10,
        account: 'legacy_md5',
        password: legacyMd5,
      });
      await expect(
        service.changePassword(10, {
          current_password: legacy75Bytes,
          new_password: prefix72Bytes,
        }),
      ).rejects.toThrow(samePasswordError);

      // 场景 2：历史超长 bcrypt 密码尝试改为其前 72 字节
      const legacyBcrypt = await bcrypt.hash(legacy75Bytes, 4);
      repository.findActiveWithPasswordById.mockResolvedValueOnce({
        id: 10,
        account: 'legacy_bcrypt',
        password: legacyBcrypt,
      });
      await expect(
        service.changePassword(10, {
          current_password: legacy75Bytes,
          new_password: prefix72Bytes,
        }),
      ).rejects.toThrow(samePasswordError);

      // 场景 3：<= 72 字节密码与含 NUL 字节循环填充后的 bcrypt 等价密码
      const shortBcrypt = await bcrypt.hash('abc123', 4);
      repository.findActiveWithPasswordById.mockResolvedValueOnce({
        id: 10,
        account: 'short_bcrypt',
        password: shortBcrypt,
      });
      await expect(
        service.changePassword(10, {
          current_password: 'abc123',
          new_password: 'abc123\0abc123',
        }),
      ).rejects.toThrow(samePasswordError);
      expect(
        repository.updatePasswordAndRevokeResetTokens,
      ).not.toHaveBeenCalled();

      // 场景 4：改为真正不同的新密码应正常通过
      repository.findActiveWithPasswordById.mockResolvedValueOnce({
        id: 10,
        account: 'legacy_md5',
        password: legacyMd5,
      });
      repository.updatePasswordAndRevokeResetTokens.mockResolvedValueOnce(
        undefined,
      );
      await expect(
        service.changePassword(10, {
          current_password: legacy75Bytes,
          new_password: 'BrandNewPass123!',
        }),
      ).resolves.toEqual({ updated: true });
    });
  });

  describe('password reset', () => {
    it('returns uniform accepted:true immediately without waiting for slow SMTP delivery', async () => {
      repository.findActiveForPasswordResetByAccount.mockResolvedValue({
        id: 10,
        account: 'alice',
        nick_name: 'Alice',
        email: 'alice@example.com',
      });
      repository.issuePasswordResetToken.mockResolvedValue({ id: 88 });

      let releaseMail!: () => void;
      mailService.send.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseMail = resolve;
          }),
      );

      // 即使邮件发送被挂起，requestPasswordReset 也必须立即返回 200 accepted:true，不暴露耗时差
      const res = await service.requestPasswordReset({ account: 'alice' });
      expect(res).toEqual({ accepted: true });

      // 等待后台派发推进到 mailService.send，再放行并排空
      while (mailService.send.mock.calls.length === 0) {
        await new Promise((r) => setTimeout(r, 1));
      }
      releaseMail();
      await service.flushPendingPasswordResetTasks();
      expect(mailService.send).toHaveBeenCalledTimes(1);
    });

    it('drops queued reset dispatches and refuses new enqueues once onModuleDestroy begins', async () => {
      await service.onModuleDestroy();
      await expect(
        service.requestPasswordReset({ account: 'alice' }),
      ).resolves.toEqual({ accepted: true });
      await service.flushPendingPasswordResetTasks();
      expect(
        repository.findActiveForPasswordResetByAccount,
      ).not.toHaveBeenCalled();
    });

    it('returns uniform accepted:true without sending mail when user is missing or has invalid email', async () => {
      repository.findActiveForPasswordResetByAccount.mockResolvedValueOnce(
        null,
      );
      await expect(
        service.requestPasswordReset({ account: 'ghost' }),
      ).resolves.toEqual({ accepted: true });

      repository.findActiveForPasswordResetByAccount.mockResolvedValueOnce({
        id: 10,
        account: 'no_email',
        nick_name: 'NoEmail',
        email: '',
      });
      await expect(
        service.requestPasswordReset({ account: 'no_email' }),
      ).resolves.toEqual({ accepted: true });

      await service.flushPendingPasswordResetTasks();
      expect(repository.issuePasswordResetToken).not.toHaveBeenCalled();
      expect(mailService.send).not.toHaveBeenCalled();
    });

    it('stores 36-char SHA-256 token hash in DB, sends raw token link via MailService, and revokes on mail failure', async () => {
      repository.findActiveForPasswordResetByAccount.mockResolvedValue({
        id: 10,
        account: 'alice',
        nick_name: 'Alice',
        email: 'alice@example.com',
      });
      repository.issuePasswordResetToken.mockResolvedValue({ id: 77 });
      mailService.send.mockResolvedValueOnce(undefined);

      const res = await service.requestPasswordReset({ account: 'alice' });
      expect(res).toEqual({ accepted: true });
      await service.flushPendingPasswordResetTasks();

      const [, expectedEmail, storedHash] = repository.issuePasswordResetToken
        .mock.calls[0] as [number, string, string];
      expect(expectedEmail).toBe('alice@example.com');
      expect(storedHash).toHaveLength(36);
      expect(storedHash).toMatch(/^[a-f0-9]{36}$/);

      const mailArg = mailService.send.mock.calls[0][0] as {
        to: string;
        text: string;
      };
      expect(mailArg.to).toBe('alice@example.com');
      const tokenMatch = mailArg.text.match(/\?token=([A-Za-z0-9_-]+)/);
      expect(tokenMatch).not.toBeNull();
      const rawToken = tokenMatch![1];
      expect(hashPasswordResetToken(rawToken)).toBe(storedHash);

      // 模拟发信失败：后台自动补偿作废令牌，且对外统一返回 accepted:true 防账号枚举
      mailService.send.mockRejectedValueOnce(new Error('smtp down'));
      repository.revokePasswordResetTokenById.mockResolvedValueOnce(undefined);

      await expect(
        service.requestPasswordReset({ account: 'alice' }),
      ).resolves.toEqual({ accepted: true });
      await service.flushPendingPasswordResetTasks();
      expect(repository.revokePasswordResetTokenById).toHaveBeenCalledWith(77);
    });

    it('rejects invalid confirm token before running bcrypt hash to avoid CPU amplification', async () => {
      repository.findActivePasswordResetCandidate.mockResolvedValueOnce(null);
      const hashSpy = vi.spyOn(passwordService, 'hash');

      await expect(
        service.confirmPasswordReset({
          token: 'invalid_random_token_123456',
          new_password: 'NewPassword123!',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(hashSpy).not.toHaveBeenCalled();
      expect(
        repository.consumePasswordResetTokenAndUpdatePassword,
      ).not.toHaveBeenCalled();
    });
  });

  describe('admin operations', () => {
    it('blocks createAdminUser with explicit role_ids when operator lacks userRoleInfo:saveRoleData', async () => {
      authService.getUserRolesAndPermissionKeys.mockResolvedValueOnce({
        roles: ['staff_creator'],
        permissionKeys: ['userInfo:add'],
      });

      await expect(
        service.createAdminUser(
          {
            account: 'escalated',
            password: 'Password123!',
            role_ids: [1],
          },
          5,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(repository.createByAdmin).not.toHaveBeenCalled();
    });

    it('prevents admin from deleting self or clearing all own roles', async () => {
      await expect(service.removeAdminUser(1, 1)).rejects.toThrow(
        ConflictException,
      );
      expect(repository.softDeleteByAdmin).not.toHaveBeenCalled();

      await expect(
        service.replaceAdminUserRoles(1, { role_ids: [] }, 1),
      ).rejects.toThrow(ConflictException);
      expect(repository.replaceUserRoles).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when deleting missing user', async () => {
      repository.softDeleteByAdmin.mockResolvedValue(false);

      await expect(service.removeAdminUser(99, 1)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deduplicates role_ids before calling repository.replaceUserRoles', async () => {
      repository.replaceUserRoles.mockResolvedValue([
        { id: 1, role_name: 'admin' },
        { id: 2, role_name: 'buyer' },
      ]);

      const roles = await service.replaceAdminUserRoles(
        2,
        { role_ids: [2, 1, 2] },
        1,
      );

      expect(roles).toHaveLength(2);
      expect(repository.replaceUserRoles).toHaveBeenCalledWith(2, [2, 1], 1);
    });
  });
});
