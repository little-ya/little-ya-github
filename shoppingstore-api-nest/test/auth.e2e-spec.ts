import { createHash } from 'node:crypto';
import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { Permissions } from '../src/auth/decorators/permissions.decorator.js';
import { Roles } from '../src/auth/decorators/roles.decorator.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

@Controller('rbac-test')
class RbacTestController {
  @Get('perm-protected')
  @Permissions('product:create')
  permProtected() {
    return { ok: true };
  }

  @Get('role-protected')
  @Roles('超级管理员')
  roleProtected() {
    return { ok: true };
  }
}

interface StoredUser {
  id: number;
  account: string;
  password: string;
  nick_name: string;
  avatar: string;
  telephone: string;
  email: string;
  create_at: Date;
  is_del: boolean;
}

describe('Auth & RBAC (e2e)', () => {
  let app: NestExpressApplication;
  let users: StoredUser[];
  let roleLinksByUserId: Map<number, unknown[]>;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'e2e-test-jwt-secret-at-least-32-characters');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('LEGACY_MD5_SALT', 'e2e-legacy-salt');

    const legacyMd5 = createHash('md5')
      .update('123456e2e-legacy-salt')
      .digest('hex');
    users = [
      {
        id: 1,
        account: 'zhang',
        password: legacyMd5,
        nick_name: '管理员',
        avatar: '/admin.png',
        telephone: '13800000000',
        email: 'admin@example.com',
        create_at: new Date('2024-01-01T00:00:00Z'),
        is_del: false,
      },
    ];

    roleLinksByUserId = new Map<number, unknown[]>([
      [
        1,
        [
          {
            role_info: {
              role_name: '超级管理员',
              role_permission_info: [
                {
                  permission_info: {
                    id: 10,
                    permission_name: '商品管理',
                    permission_type: 0,
                    permission_key: 'product',
                    icon: 'goods',
                    route_path: '/product',
                    component_path: null,
                    parent_id: 0,
                    sort: 1,
                    is_del: false,
                  },
                },
                {
                  permission_info: {
                    id: 11,
                    permission_name: '新增商品',
                    permission_type: 2,
                    permission_key: 'product:create',
                    icon: null,
                    route_path: null,
                    component_path: null,
                    parent_id: 10,
                    sort: 1,
                    is_del: false,
                  },
                },
              ],
            },
          },
        ],
      ],
    ]);

    const mockPrisma = {
      $transaction: vi.fn(),
      $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
      user_info: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { id?: number; account?: string; is_del?: boolean };
          }) => {
            return (
              users.find(
                (u) =>
                  (where.id === undefined || u.id === where.id) &&
                  (where.account === undefined ||
                    u.account === where.account) &&
                  (where.is_del === undefined || u.is_del === where.is_del),
              ) ?? null
            );
          },
        ),
        create: vi.fn(
          async ({ data }: { data: Omit<StoredUser, 'id' | 'is_del'> }) => {
            const created: StoredUser = {
              id: users.length + 1,
              ...data,
              is_del: false,
            };
            users.push(created);
            return created;
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id?: number; is_del?: boolean; password?: string };
            data: Partial<StoredUser>;
          }) => {
            let count = 0;
            for (const target of users) {
              if (where.id !== undefined && target.id !== where.id) continue;
              if (where.is_del !== undefined && target.is_del !== where.is_del)
                continue;
              if (
                where.password !== undefined &&
                target.password !== where.password
              ) {
                continue;
              }
              Object.assign(target, data);
              count += 1;
            }
            return { count };
          },
        ),
      },
      user_role_info: {
        findMany: vi.fn(async ({ where }: { where: { user_id: number } }) => {
          return roleLinksByUserId.get(where.user_id) ?? [];
        }),
      },
    };
    mockPrisma.$transaction.mockImplementation(
      async <T>(cb: (tx: typeof mockPrisma) => Promise<T>): Promise<T> =>
        cb(mockPrisma),
    );

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [RbacTestController],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  it('rejects invalid register payloads, whitespace password, unsafe avatar, and oversized login with 400', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ account: 'ab', password: '123', extraField: 'nope' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ account: 'validuser', password: '      ' })
      .expect(400);

    // 25 个中文字符为 75 UTF-8 字节，超过 bcrypt 72 字节上限必须被拒绝
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ account: 'validuser', password: '密'.repeat(25) })
      .expect(400);

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        account: 'validuser',
        password: 'p'.repeat(10),
        avatar: 'javascript:alert(1)',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'a'.repeat(300), password: '123456' })
      .expect(400);
  });

  it('registers a user, hides password, and rejects duplicate accounts with 409', async () => {
    const validInput = 'p'.repeat(10);
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        account: '  alice  ',
        password: validInput,
        email: 'alice@example.com',
      })
      .expect(201);

    expect(res.body.code).toBe(0);
    expect(res.body.message).toBe('ok');
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user).toMatchObject({
      account: 'alice',
      nick_name: 'alice',
      email: 'alice@example.com',
    });
    expect(res.body.data.user.password).toBeUndefined();

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ account: 'alice', password: validInput })
      .expect(409);
  });

  it('logs in legacy MD5 user, lazily upgrades password to bcrypt, and returns RBAC tree', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'zhang', password: '123456' })
      .expect(200);

    expect(res.body.code).toBe(0);
    expect(res.body.message).toBe('ok');
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user.account).toBe('zhang');
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.body.data.roles).toEqual(['超级管理员']);
    expect(res.body.data.permissionKeys).toEqual(['product', 'product:create']);
    expect(res.body.data.permissionTree).toHaveLength(1);
    expect(res.body.data.permissionTree[0].children).toHaveLength(1);

    // 验证密码已自动升级为 bcrypt 哈希，且二次登录仍通过
    expect(users[0].password).toMatch(/^\$2[aby]\$/);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'zhang', password: '123456' })
      .expect(200);
  });

  it('returns 401 for wrong credentials and unauthenticated /auth/me', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'zhang', password: 'wrong' })
      .expect(401);

    await request(app.getHttpServer()).get('/auth/me').expect(401);

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer invalid.token.here')
      .expect(401);
  });

  it('returns current profile on /auth/me and rejects token once user is soft-deleted', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'zhang', password: '123456' })
      .expect(200);
    const token = loginRes.body.data.accessToken as string;

    const meRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(meRes.body.code).toBe(0);
    expect(meRes.body.message).toBe('ok');
    expect(meRes.body.data.user.account).toBe('zhang');
    expect(meRes.body.data.user.password).toBeUndefined();
    expect(meRes.body.data.roles).toEqual(['超级管理员']);
    expect(meRes.body.data.permissionKeys).toEqual([
      'product',
      'product:create',
    ]);
    expect(meRes.body.data.permissionTree).toHaveLength(1);

    // 软删除用户后，旧 JWT 应立即被拒绝
    users[0].is_del = true;
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('enforces @Permissions and @Roles guards with 403 for unauthorized users and 200 for authorized users', async () => {
    // 管理员拥有 product:create 与 超级管理员 角色
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'zhang', password: '123456' })
      .expect(200);
    const adminToken = adminLogin.body.data.accessToken as string;

    await request(app.getHttpServer())
      .get('/rbac-test/perm-protected')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({ code: 0, data: { ok: true }, message: 'ok' });

    await request(app.getHttpServer())
      .get('/rbac-test/role-protected')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({ code: 0, data: { ok: true }, message: 'ok' });

    // 新注册普通用户无任何角色/权限
    const userReg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ account: 'normal_user', password: 'u'.repeat(10) })
      .expect(201);
    const userToken = userReg.body.data.accessToken as string;

    const perm403 = await request(app.getHttpServer())
      .get('/rbac-test/perm-protected')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
    expect(perm403.headers['x-request-id']).toBeTruthy();
    expect(perm403.body).toEqual({
      code: 403,
      data: null,
      message: expect.any(String),
    });

    await request(app.getHttpServer())
      .get('/rbac-test/role-protected')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });

  it('exposes Swagger OpenAPI document containing auth endpoints and bearer auth', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    expect(res.body.paths['/auth/register']).toBeDefined();
    expect(res.body.paths['/auth/login']).toBeDefined();
    expect(res.body.paths['/auth/me']).toBeDefined();
    expect(res.body.components?.securitySchemes?.bearer).toBeDefined();
  });
});
