import { createHash } from 'node:crypto';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../prisma/prisma.service.js';
import { buildAccountLockKey } from './account-lock.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';

interface MockPrisma {
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
  user_info: {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  user_role_info: {
    findMany: ReturnType<typeof vi.fn>;
  };
}

function createMockPrisma(): MockPrisma {
  const mock: MockPrisma = {
    $transaction: vi.fn(),
    $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
    user_info: {
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    user_role_info: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  mock.$transaction.mockImplementation(
    async <T>(cb: (tx: MockPrisma) => Promise<T>): Promise<T> => cb(mock),
  );
  return mock;
}

describe('AuthService', () => {
  let prisma: MockPrisma;
  let passwordService: PasswordService;
  let jwtService: JwtService;
  let service: AuthService;

  beforeEach(() => {
    prisma = createMockPrisma();
    passwordService = new PasswordService();
    jwtService = new JwtService({ secret: 's'.repeat(32) });
    service = new AuthService(
      prisma as unknown as PrismaService,
      passwordService,
      jwtService,
    );
  });

  describe('register', () => {
    it('creates user with bcrypt hash and returns token without password', async () => {
      prisma.user_info.findFirst.mockResolvedValue(null);
      prisma.user_info.create.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 221,
          ...data,
        }),
      );

      const validInput = 'a'.repeat(10);
      const res = await service.register({
        account: 'alice',
        password: validInput,
      });

      expect(prisma.user_info.create).toHaveBeenCalledTimes(1);
      const createArg = prisma.user_info.create.mock.calls[0][0] as {
        data: {
          password: string;
          nick_name: string;
          avatar: string;
          telephone: string;
          email: string;
        };
      };
      expect(createArg.data.password).toMatch(/^\$2[aby]\$/);
      expect(createArg.data.nick_name).toBe('alice');
      expect(createArg.data.avatar).toBe('');
      expect(createArg.data.telephone).toBe('');
      expect(createArg.data.email).toBe('');

      expect(res.accessToken).toEqual(expect.any(String));
      expect(res.user).toEqual({
        id: 221,
        account: 'alice',
        nick_name: 'alice',
        avatar: '',
        telephone: '',
        email: '',
      });
      expect('password' in res.user).toBe(false);
    });

    it('throws ConflictException when active account already exists and releases advisory lock', async () => {
      prisma.user_info.findFirst.mockResolvedValue({ id: 1, account: 'alice' });

      await expect(
        service.register({ account: 'alice', password: 'a'.repeat(10) }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.user_info.create).not.toHaveBeenCalled();
      // GET_LOCK + RELEASE_LOCK both called even on ConflictException
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('maps Prisma P2002 unique constraint violation to ConflictException', async () => {
      prisma.user_info.findFirst.mockResolvedValue(null);
      prisma.user_info.create.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.register({ account: 'alice', password: 'a'.repeat(10) }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('uses explicit transaction timeout > lock wait and preserves primary error if RELEASE_LOCK fails', async () => {
      const dbError = new Error('primary db failure');
      prisma.user_info.findFirst.mockResolvedValue(null);
      prisma.user_info.create.mockRejectedValue(dbError);
      prisma.$queryRaw
        .mockResolvedValueOnce([{ locked: 1 }])
        .mockRejectedValueOnce(new Error('closed tx'));

      await expect(
        service.register({ account: 'alice', password: 'a'.repeat(10) }),
      ).rejects.toBe(dbError);
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        timeout: 10_000,
      });
    });

    it('throws ConflictException when GET_LOCK times out without calling RELEASE_LOCK', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{ locked: 0 }]);

      await expect(
        service.register({ account: 'alice', password: 'a'.repeat(10) }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.user_info.create).not.toHaveBeenCalled();
    });

    it('serializes concurrent registrations for the same account so only one succeeds', async () => {
      let stored: Record<string, unknown> | null = null;
      prisma.user_info.findFirst.mockImplementation(async () => stored);
      prisma.user_info.create.mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => {
          stored = { id: 300, ...data };
          return stored;
        },
      );

      const results = await Promise.allSettled([
        service.register({
          account: 'concurrent_user',
          password: 'a'.repeat(10),
        }),
        service.register({
          account: 'concurrent_user',
          password: 'b'.repeat(10),
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.user_info.create).toHaveBeenCalledTimes(1);
    });

    it('caps concurrent lock transactions at 4 across overlapping distinct-account registrations', async () => {
      vi.spyOn(passwordService, 'hash').mockResolvedValue('$2b$10$mockedhash');
      let inFlight = 0;
      let peakInFlight = 0;
      const gates: Array<() => void> = [];

      prisma.user_info.findFirst.mockResolvedValue(null);
      prisma.user_info.create.mockImplementation(
        async ({ data }: { data: { account: string } }) => {
          inFlight += 1;
          peakInFlight = Math.max(peakInFlight, inFlight);
          await new Promise<void>((resolve) => {
            gates.push(resolve);
          });
          inFlight -= 1;
          return {
            id: Math.floor(Math.random() * 1000) + 100,
            account: data.account,
            nick_name: data.account,
            avatar: '',
            telephone: '',
            email: '',
          };
        },
      );

      // 先并发发起 6 个不同账号注册（前 4 个占满槽位，后 2 个进入等待队列）
      const batch = Array.from({ length: 6 }, (_, i) =>
        service.register({ account: `user_${i}`, password: 'a'.repeat(10) }),
      );

      // 等待前 4 个进入 create
      while (gates.length < 4) {
        await new Promise((r) => setTimeout(r, 1));
      }
      expect(peakInFlight).toBe(4);

      // 在释放第 1 个槽位的同一轮微任务里插入 2 个新账号，验证不会插队突破上限 4
      gates.shift()!();
      batch.push(
        service.register({ account: 'user_6', password: 'a'.repeat(10) }),
        service.register({ account: 'user_7', password: 'a'.repeat(10) }),
      );

      // 逐一放行剩余请求直至全部完成
      const drain = setInterval(() => {
        const release = gates.shift();
        if (release) release();
      }, 1);

      try {
        const results = await Promise.all(batch);
        expect(results).toHaveLength(8);
      } finally {
        clearInterval(drain);
      }

      expect(peakInFlight).toBe(4);
    });
  });

  describe('login', () => {
    it('logs in bcrypt user, returns token, user, roles, permissionKeys and tree', async () => {
      const bcryptHash = await passwordService.hash('123456');
      prisma.user_info.findFirst.mockResolvedValue({
        id: 1,
        account: 'zhang',
        password: bcryptHash,
        nick_name: '管理员',
        avatar: '/a.png',
        telephone: '13800000000',
        email: 'a@example.com',
        is_del: false,
      });
      prisma.user_role_info.findMany.mockResolvedValue([
        {
          role_info: {
            role_name: '超级管理员',
            role_permission_info: [
              {
                permission_info: {
                  id: 1,
                  permission_name: '系统管理',
                  permission_type: 0,
                  permission_key: 'system',
                  icon: 'setting',
                  route_path: '/system',
                  component_path: null,
                  parent_id: 0,
                  sort: 1,
                  is_del: false,
                },
              },
              {
                permission_info: {
                  id: 2,
                  permission_name: '用户管理',
                  permission_type: 1,
                  permission_key: 'system:user',
                  icon: 'user',
                  route_path: '/system/user',
                  component_path: '/views/user/UserList',
                  parent_id: 1,
                  sort: 1,
                  is_del: false,
                },
              },
            ],
          },
        },
      ]);

      const res = await service.login({ account: 'zhang', password: '123456' });

      expect(prisma.user_info.findFirst).toHaveBeenCalledWith({
        where: { account: 'zhang', is_del: false },
        orderBy: { id: 'asc' },
      });
      expect(res.accessToken).toEqual(expect.any(String));
      expect(res.user).toEqual({
        id: 1,
        account: 'zhang',
        nick_name: '管理员',
        avatar: '/a.png',
        telephone: '13800000000',
        email: 'a@example.com',
      });
      expect(res.roles).toEqual(['超级管理员']);
      expect(res.permissionKeys).toEqual(['system', 'system:user']);
      expect(res.permissionTree).toHaveLength(1);
      expect(res.permissionTree[0].children).toHaveLength(1);
      expect(prisma.user_info.updateMany).not.toHaveBeenCalled();
    });

    it('upgrades legacy MD5 password to bcrypt on successful login with CAS guard', async () => {
      const legacyMd5 = createHash('md5').update('123456').digest('hex');
      prisma.user_info.findFirst.mockResolvedValue({
        id: 2,
        account: 'legacy',
        password: legacyMd5,
        nick_name: '旧账号',
        avatar: '',
        telephone: '',
        email: '',
        is_del: false,
      });
      prisma.user_info.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.login({
        account: 'legacy',
        password: '123456',
      });

      expect(res.accessToken).toEqual(expect.any(String));
      expect(prisma.user_info.updateMany).toHaveBeenCalledTimes(1);
      const updateArg = prisma.user_info.updateMany.mock.calls[0][0] as {
        where: { id: number; is_del: boolean; password: string };
        data: { password: string };
      };
      expect(updateArg.where).toEqual({
        id: 2,
        is_del: false,
        password: legacyMd5,
      });
      expect(updateArg.data.password).toMatch(/^\$2[aby]\$/);
    });

    it('still succeeds when lazy bcrypt upgrade write-back fails', async () => {
      const legacyMd5 = createHash('md5').update('123456').digest('hex');
      prisma.user_info.findFirst.mockResolvedValue({
        id: 2,
        account: 'legacy',
        password: legacyMd5,
        nick_name: '旧账号',
        avatar: '',
        telephone: '',
        email: '',
        is_del: false,
      });
      prisma.user_info.updateMany.mockRejectedValue(new Error('db busy'));

      const res = await service.login({
        account: 'legacy',
        password: '123456',
      });
      expect(res.user.id).toBe(2);
    });

    it('normalizes case and diacritics identically in AccountLockService lock keys', () => {
      expect(buildAccountLockKey('Äbc')).toBe(buildAccountLockKey('Abc'));
      expect(buildAccountLockKey('  café  ')).toBe(buildAccountLockKey('CAFE'));
    });

    it('throws UnauthorizedException for missing user or wrong password', async () => {
      prisma.user_info.findFirst.mockResolvedValue(null);
      await expect(
        service.login({ account: 'nobody', password: '123456' }),
      ).rejects.toThrow(UnauthorizedException);

      const bcryptHash = await passwordService.hash('123456');
      prisma.user_info.findFirst.mockResolvedValue({
        id: 1,
        account: 'zhang',
        password: bcryptHash,
        nick_name: '管理员',
        avatar: '',
        telephone: '',
        email: '',
        is_del: false,
      });
      await expect(
        service.login({ account: 'zhang', password: 'wrong' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('getProfile', () => {
    it('returns sanitized user without password along with roles, permissionKeys and tree', async () => {
      prisma.user_info.findFirst.mockResolvedValue({
        id: 8,
        account: 'zhang',
        nick_name: '管理员',
        avatar: '/admin.png',
        telephone: '13800000000',
        email: 'admin@example.com',
      });
      prisma.user_role_info.findMany.mockResolvedValue([
        {
          role_info: {
            role_name: '超级管理员',
            role_permission_info: [
              {
                permission_info: {
                  id: 1,
                  permission_name: '系统管理',
                  permission_type: 0,
                  permission_key: 'system',
                  icon: 'setting',
                  route_path: '/system',
                  component_path: null,
                  parent_id: 0,
                  sort: 1,
                  is_del: false,
                },
              },
            ],
          },
        },
      ]);

      const profile = await service.getProfile(8);

      expect(profile.user).toEqual({
        id: 8,
        account: 'zhang',
        nick_name: '管理员',
        avatar: '/admin.png',
        telephone: '13800000000',
        email: 'admin@example.com',
      });
      expect('password' in profile.user).toBe(false);
      expect(profile.roles).toEqual(['超级管理员']);
      expect(profile.permissionKeys).toEqual(['system']);
      expect(profile.permissionTree).toHaveLength(1);
    });

    it('throws UnauthorizedException when user does not exist or is soft-deleted', async () => {
      prisma.user_info.findFirst.mockResolvedValue(null);
      await expect(service.getProfile(999)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });
});
