import 'dotenv/config';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import {
  MAIL_SERVICE,
  type SendMailInput,
} from '../src/mail/mail.interface.js';
import { parseLocalDatabaseUrl } from '../src/prisma/database-url.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { UserService } from '../src/user/services/user.service.js';
import { UserModule } from '../src/user/user.module.js';

function resolveIsolatedTestDatabaseUrl(): string {
  const testDbUrl = process.env.CONCURRENCY_TEST_DATABASE_URL?.trim();
  if (!testDbUrl) {
    throw new Error(
      'CONCURRENCY_TEST_DATABASE_URL 未配置：为防止并发测试误触应用库，必须在 .env 中配置独立隔离测试库',
    );
  }

  const parsedTestUrl = parseLocalDatabaseUrl(testDbUrl);
  const testDbName = decodeURIComponent(
    parsedTestUrl.pathname.replace(/^\//, ''),
  )
    .trim()
    .toLowerCase();
  if (!testDbName || testDbName === 'shopping_store') {
    throw new Error(
      'CONCURRENCY_TEST_DATABASE_URL 必须指定有效的独立测试库名（禁止为空或指向应用库 shopping_store）',
    );
  }

  const appDbUrl = process.env.DATABASE_URL?.trim();
  if (appDbUrl) {
    const parsedAppUrl = parseLocalDatabaseUrl(appDbUrl);
    const appDbName = decodeURIComponent(
      parsedAppUrl.pathname.replace(/^\//, ''),
    )
      .trim()
      .toLowerCase();
    if (testDbName === appDbName) {
      throw new Error(
        `CONCURRENCY_TEST_DATABASE_URL (${testDbName}) 不能与 DATABASE_URL (${appDbName}) 指向同一个数据库`,
      );
    }
  }

  return testDbUrl;
}

/**
 * 真实 MySQL InnoDB 用户模块并发集成测试：
 * 1. AuthService.register 与 UserService.createAdminUser 并发抢注同账号仅成功 1 次
 * 2. 同一找回密码令牌 10 并发确认重置仅成功 1 次（防双消费与死锁）
 * 3. 并发角色分配与管理端软删除零死锁且最终状态一致（含触发器 deleted_at 校验）
 */
describe('User Concurrency & Password Reset Integration (Real MySQL InnoDB)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let authService: AuthService;
  let userService: UserService;
  const sentMails: SendMailInput[] = [];

  const createdUserIds: number[] = [];
  const createdRoleIds: number[] = [];
  const createdPermissionIds: number[] = [];

  beforeAll(async () => {
    const testDbUrl = resolveIsolatedTestDatabaseUrl();

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              DATABASE_URL: testDbUrl,
              JWT_SECRET: 'concurrency-test-user-module-secret-32chars',
              JWT_EXPIRES_IN: '1h',
              MAIL_DRIVER: 'log',
              PASSWORD_RESET_URL_BASE: 'https://shop.example.com/reset',
              PASSWORD_RESET_TTL_MS: '1800000',
            }),
          ],
        }),
        PrismaModule,
        AuthModule,
        UserModule,
      ],
    })
      .overrideProvider(MAIL_SERVICE)
      .useValue({
        send: async (input: SendMailInput) => {
          sentMails.push(input);
        },
      })
      .compile();

    prisma = moduleRef.get(PrismaService);
    authService = moduleRef.get(AuthService);
    userService = moduleRef.get(UserService);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        if (createdUserIds.length > 0) {
          await prisma.forget_admin_password.deleteMany({
            where: { admin_id: { in: createdUserIds } },
          });
          await prisma.user_role_info.deleteMany({
            where: { user_id: { in: createdUserIds } },
          });
          await prisma.user_info.deleteMany({
            where: { id: { in: createdUserIds } },
          });
        }
        if (createdRoleIds.length > 0) {
          await prisma.role_permission_info.deleteMany({
            where: { role_id: { in: createdRoleIds } },
          });
          await prisma.role_info.deleteMany({
            where: { id: { in: createdRoleIds } },
          });
        }
        if (createdPermissionIds.length > 0) {
          await prisma.permission_info.deleteMany({
            where: { id: { in: createdPermissionIds } },
          });
        }
      }
    } finally {
      await moduleRef?.close();
    }
  });

  async function createIsolatedRole(tag: string): Promise<number> {
    const role = await prisma.role_info.create({
      data: {
        role_name: `user_conc_role_${tag}_${Date.now()}_${Math.floor(Math.random() * 100_000)}`,
        create_at: new Date(),
        is_del: false,
      },
      select: { id: true },
    });
    createdRoleIds.push(role.id);
    return role.id;
  }

  async function createOperatorWithRoleAssignPermission(
    tag: string,
  ): Promise<number> {
    const now = new Date();
    const roleId = await createIsolatedRole(`op_${tag}`);
    const perm = await prisma.permission_info.create({
      data: {
        permission_name: `并发测试分配角色_${tag}`,
        permission_type: 2,
        permission_key: 'userRoleInfo:saveRoleData',
        parent_id: 0,
        sort: 0,
        create_at: now,
        is_del: false,
      },
      select: { id: true },
    });
    createdPermissionIds.push(perm.id);
    await prisma.role_permission_info.create({
      data: {
        role_id: roleId,
        permission_id: perm.id,
        create_at: now,
        is_del: false,
      },
    });
    const operator = await prisma.user_info.create({
      data: {
        account: `op_${tag}_${Date.now()}_${Math.floor(Math.random() * 100_000)}`,
        password: 'unused',
        nick_name: 'op',
        avatar: '',
        telephone: '',
        email: '',
        create_at: now,
        is_del: false,
      },
      select: { id: true },
    });
    createdUserIds.push(operator.id);
    await prisma.user_role_info.create({
      data: {
        user_id: operator.id,
        role_id: roleId,
        create_at: now,
        is_del: false,
      },
    });
    return operator.id;
  }

  it('serializes concurrent AuthService.register and UserService.createAdminUser on MySQL collation-equivalent accounts (mäs/maß/MAS/mas)', async () => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const baseAccount = `mas_${suffix}`;
    const eszettVariant = `maß_${suffix}`;
    const diacriticVariant = `mäs_${suffix}`;
    const upperVariant = `MAS_${suffix}`;
    const operatorId = await createOperatorWithRoleAssignPermission('race');

    const results = await Promise.allSettled([
      authService.register({ account: baseAccount, password: 'Password1!' }),
      userService.createAdminUser(
        { account: eszettVariant, password: 'Password2!', role_ids: [] },
        operatorId,
      ),
      authService.register({
        account: diacriticVariant,
        password: 'Password3!',
      }),
      userService.createAdminUser(
        { account: upperVariant, password: 'Password4!', role_ids: [] },
        operatorId,
      ),
    ]);

    const dbRows = await prisma.user_info.findMany({
      where: { account: baseAccount, is_del: false },
      select: { id: true },
    });
    // 断言前登记所有写入的用户 ID，避免测试失败时残留测试数据
    for (const row of dbRows) {
      createdUserIds.push(row.id);
    }

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(3);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
    }
    expect(dbRows).toHaveLength(1);
  });

  it('allows a password reset token to be consumed exactly once under 10 concurrent confirm requests', async () => {
    const account = `reset_conc_${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const created = await authService.register({
      account,
      password: 'InitialPassword1!',
      email: `${account}@example.com`,
    });
    createdUserIds.push(created.user.id);

    const mailCountBefore = sentMails.length;
    await userService.requestPasswordReset({ account });
    await userService.flushPendingPasswordResetTasks();
    expect(sentMails.length).toBe(mailCountBefore + 1);
    const rawToken = sentMails[sentMails.length - 1].text.match(
      /\?token=([A-Za-z0-9_-]+)/,
    )![1];

    const attempts = Array.from({ length: 10 }, (_, idx) =>
      userService
        .confirmPasswordReset({
          token: rawToken,
          new_password: `WinnerPass_${idx}_!`,
        })
        .then(() => idx),
    );
    const results = await Promise.allSettled(attempts);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        BadRequestException,
      );
    }

    const winnerIdx = (fulfilled[0] as PromiseFulfilledResult<number>).value;
    const loginRes = await authService.login({
      account,
      password: `WinnerPass_${winnerIdx}_!`,
    });
    expect(loginRes.user.id).toBe(created.user.id);

    const activeTokens = await prisma.forget_admin_password.count({
      where: { admin_id: created.user.id, is_del: false },
    });
    expect(activeTokens).toBe(0);
  });

  it('handles concurrent role replacements and soft-delete without deadlocks and sets deleted_at via trigger', async () => {
    const roleA = await createIsolatedRole('A');
    const roleB = await createIsolatedRole('B');
    const operatorId = await createOperatorWithRoleAssignPermission('roles');
    const target = await userService.createAdminUser(
      {
        account: `role_target_${Date.now()}_${Math.floor(Math.random() * 100_000)}`,
        password: 'Password123!',
        role_ids: [roleA],
      },
      operatorId,
    );
    createdUserIds.push(target.id);

    const ops = [
      userService.replaceAdminUserRoles(
        target.id,
        { role_ids: [roleA, roleB] },
        operatorId,
      ),
      userService.replaceAdminUserRoles(
        target.id,
        { role_ids: [roleB] },
        operatorId,
      ),
      userService.removeAdminUser(target.id, operatorId),
      userService.replaceAdminUserRoles(
        target.id,
        { role_ids: [roleA] },
        operatorId,
      ),
    ];

    const settled = await Promise.allSettled(ops);
    // 软删除必须成功，其余角色更新要么在软删前成功、要么因用户已软删报 404，绝不能发生死锁或 500
    expect(settled[2].status).toBe('fulfilled');
    for (const r of settled) {
      if (r.status === 'rejected') {
        expect(r.reason).toBeInstanceOf(NotFoundException);
      }
    }

    const userRow = await prisma.user_info.findUnique({
      where: { id: target.id },
      select: { is_del: true, deleted_at: true, deleted_by: true },
    });
    expect(userRow?.is_del).toBe(true);
    expect(userRow?.deleted_at).toBeInstanceOf(Date);
    expect(userRow?.deleted_by).toBe(operatorId);

    const activeRoleLinks = await prisma.user_role_info.count({
      where: { user_id: target.id, is_del: false },
    });
    expect(activeRoleLinks).toBe(0);
  });
});
