import { createHash } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import {
  MAIL_SERVICE,
  type SendMailInput,
} from '../src/mail/mail.interface.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  STORAGE_SERVICE,
  type StorageSaveInput,
} from '../src/storage/storage.interface.js';
import { UserService } from '../src/user/services/user.service.js';

interface UserRow {
  id: number;
  account: string;
  password: string;
  nick_name: string;
  avatar: string;
  telephone: string;
  email: string;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

interface RoleRow {
  id: number;
  role_name: string;
  is_del: boolean;
}

interface UserRoleRow {
  id: number;
  user_id: number;
  role_id: number;
  create_at: Date;
  is_del: boolean;
  created_by: number | null;
  deleted_by: number | null;
}

interface ForgetPasswordRow {
  id: number;
  random_temp: string;
  admin_id: number;
  create_at: Date;
  is_del: boolean;
  created_by: number | null;
  deleted_by: number | null;
}

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function getSqlText(sqlObj: unknown): string {
  if (typeof sqlObj === 'string') return sqlObj;
  if (Array.isArray(sqlObj)) return sqlObj.join(' ');
  if (sqlObj && typeof sqlObj === 'object' && 'strings' in sqlObj) {
    return ((sqlObj as { strings: string[] }).strings ?? []).join(' ');
  }
  return '';
}

function getSqlValues(sqlObj: unknown, rest: unknown[]): unknown[] {
  if (
    !Array.isArray(sqlObj) &&
    sqlObj &&
    typeof sqlObj === 'object' &&
    'values' in sqlObj &&
    Array.isArray((sqlObj as { values: unknown }).values)
  ) {
    return (sqlObj as { values: unknown[] }).values;
  }
  return rest;
}

describe('User Module (e2e)', () => {
  let app: NestExpressApplication;
  let users: UserRow[];
  let roles: RoleRow[];
  let userRoles: UserRoleRow[];
  let forgetTokens: ForgetPasswordRow[];
  let rolePermissions: Map<number, string[]>;
  let sentMails: SendMailInput[];
  let storedFiles: Map<string, { url: string; buffer: Buffer }>;
  let nextUserId: number;
  let nextUserRoleId: number;
  let nextForgetId: number;
  let adminToken: string;
  let buyerToken: string;
  let addOnlyToken: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'e2e-user-module-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('LEGACY_MD5_SALT', 'legacy_salt');
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', 'memory');
    vi.stubEnv('QUEUE_DRIVER', 'memory');
    vi.stubEnv('MAIL_DRIVER', 'log');
    vi.stubEnv('PASSWORD_RESET_URL_BASE', 'https://shop.example.com/reset');
    vi.stubEnv('PASSWORD_RESET_TTL_MS', '1800000');
    vi.stubEnv('UPLOAD_MAX_FILE_SIZE_BYTES', '1024');

    nextUserId = 100;
    nextUserRoleId = 100;
    nextForgetId = 1;
    sentMails = [];
    storedFiles = new Map();

    const adminHash = await bcrypt.hash('Admin123!', 4);
    const buyerMd5 = createHash('md5')
      .update('Buyer123!legacy_salt')
      .digest('hex');

    users = [
      {
        id: 1,
        account: 'admin',
        password: adminHash,
        nick_name: '系统管理员',
        avatar: '/admin.png',
        telephone: '13800000001',
        email: 'admin@example.com',
        create_at: new Date('2026-12-01T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 2,
        account: 'buyer',
        password: buyerMd5,
        nick_name: '普通买家',
        avatar: '/buyer.png',
        telephone: '13800000002',
        email: 'buyer@example.com',
        create_at: new Date('2026-12-02T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 3,
        account: 'no_email_user',
        password: adminHash,
        nick_name: '无邮箱用户',
        avatar: '',
        telephone: '13900000003',
        email: '',
        create_at: new Date('2026-12-03T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 4,
        account: 'add_only_staff',
        password: adminHash,
        nick_name: '仅建号专员',
        avatar: '',
        telephone: '13900000004',
        email: 'addonly@example.com',
        create_at: new Date('2026-12-04T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
    ];

    roles = [
      { id: 1, role_name: 'admin', is_del: false },
      { id: 2, role_name: 'buyer', is_del: false },
      { id: 3, role_name: 'ops', is_del: false },
      { id: 4, role_name: 'deleted_role', is_del: true },
      { id: 5, role_name: 'user_creator', is_del: false },
    ];

    userRoles = [
      {
        id: 1,
        user_id: 1,
        role_id: 1,
        create_at: new Date('2026-12-01T00:00:00Z'),
        is_del: false,
        created_by: null,
        deleted_by: null,
      },
      {
        id: 2,
        user_id: 2,
        role_id: 2,
        create_at: new Date('2026-12-02T00:00:00Z'),
        is_del: false,
        created_by: null,
        deleted_by: null,
      },
      {
        id: 3,
        user_id: 4,
        role_id: 5,
        create_at: new Date('2026-12-04T00:00:00Z'),
        is_del: false,
        created_by: null,
        deleted_by: null,
      },
    ];

    forgetTokens = [];

    rolePermissions = new Map<number, string[]>([
      [
        1,
        [
          'userInfo:getListByPage',
          'userInfo:add',
          'userInfo:update',
          'userInfo:deleteById',
          'userRoleInfo:saveRoleData',
        ],
      ],
      [2, []],
      [3, ['userInfo:getListByPage']],
      [5, ['userInfo:add']],
    ]);

    const selectUserFields = (
      row: UserRow,
      select?: Record<string, boolean>,
    ) => {
      if (!select) return { ...row };
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(select)) {
        if (v) out[k] = row[k as keyof UserRow];
      }
      return out;
    };

    const matchesUserWhere = (
      row: UserRow,
      where?: {
        id?: number | { not?: number };
        account?: string | { contains?: string };
        telephone?: string | { contains?: string };
        password?: string;
        is_del?: boolean;
      },
    ) => {
      if (!where) return true;
      if (where.id !== undefined) {
        if (typeof where.id === 'number') {
          if (row.id !== where.id) return false;
        } else if (where.id.not !== undefined && row.id === where.id.not) {
          return false;
        }
      }
      if (where.is_del !== undefined && row.is_del !== where.is_del) {
        return false;
      }
      if (where.password !== undefined && row.password !== where.password) {
        return false;
      }
      if (where.account !== undefined) {
        if (typeof where.account === 'string') {
          if (row.account !== where.account) return false;
        } else if (
          where.account.contains &&
          !row.account.includes(where.account.contains)
        ) {
          return false;
        }
      }
      if (where.telephone !== undefined) {
        if (typeof where.telephone === 'string') {
          if (row.telephone !== where.telephone) return false;
        } else if (
          where.telephone.contains &&
          !row.telephone.includes(where.telephone.contains)
        ) {
          return false;
        }
      }
      return true;
    };

    const mockPrisma = {
      $transaction: vi.fn(),
      $queryRaw: vi.fn(async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const values = getSqlValues(sqlObj, rest);
        if (sql.includes('FROM user_info') && sql.includes('LIMIT 1')) {
          const minUser = [...users].sort((a, b) => a.id - b.id)[0];
          return minUser ? [{ id: minUser.id }] : [];
        }
        if (sql.includes('FROM user_info')) {
          const userId = Number(values[0]);
          const found = users.find((u) => u.id === userId && !u.is_del);
          return found ? [{ id: found.id }] : [];
        }
        if (sql.includes('FROM role_info')) {
          const idSet = new Set(values.map(Number));
          return roles
            .filter((r) => !r.is_del && idSet.has(r.id))
            .sort((a, b) => a.id - b.id)
            .map((r) => ({ id: r.id, role_name: r.role_name }));
        }
        if (sql.includes('FROM forget_admin_password')) {
          const id = Number(values[0]);
          const hash = String(values[1]);
          const found = forgetTokens.find(
            (t) => t.id === id && t.random_temp === hash && !t.is_del,
          );
          return found ? [{ id: found.id, create_at: found.create_at }] : [];
        }
        return [];
      }),
      user_info: {
        findMany: vi.fn(
          async ({
            where,
            select,
            orderBy,
            skip = 0,
            take = 10,
          }: {
            where?: Record<string, unknown>;
            select?: Record<string, boolean>;
            orderBy?: { id?: 'asc' | 'desc' };
            skip?: number;
            take?: number;
          }) => {
            let list = users.filter((u) => matchesUserWhere(u, where));
            if (orderBy?.id === 'desc') {
              list = [...list].sort((a, b) => b.id - a.id);
            } else if (orderBy?.id === 'asc') {
              list = [...list].sort((a, b) => a.id - b.id);
            }
            return list
              .slice(skip, skip + take)
              .map((u) => selectUserFields(u, select));
          },
        ),
        count: vi.fn(
          async ({ where }: { where?: Record<string, unknown> }) =>
            users.filter((u) => matchesUserWhere(u, where)).length,
        ),
        findFirst: vi.fn(
          async ({
            where,
            select,
            orderBy,
          }: {
            where?: Record<string, unknown>;
            select?: Record<string, boolean>;
            orderBy?: { id?: 'asc' | 'desc' };
          }) => {
            let list = users.filter((u) => matchesUserWhere(u, where));
            if (orderBy?.id === 'asc') {
              list = [...list].sort((a, b) => a.id - b.id);
            }
            const found = list[0];
            return found ? selectUserFields(found, select) : null;
          },
        ),
        create: vi.fn(
          async ({
            data,
            select,
          }: {
            data: Partial<UserRow> & {
              account: string;
              password: string;
              nick_name: string;
              avatar: string;
              telephone: string;
              email: string;
              create_at: Date;
            };
            select?: Record<string, boolean>;
          }) => {
            const row: UserRow = {
              id: nextUserId++,
              account: data.account,
              password: data.password,
              nick_name: data.nick_name,
              avatar: data.avatar,
              telephone: data.telephone,
              email: data.email,
              create_at: data.create_at,
              update_at: null,
              is_del: data.is_del ?? false,
              created_by: data.created_by ?? null,
              updated_by: null,
              deleted_by: null,
            };
            users.push(row);
            return selectUserFields(row, select);
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<UserRow>;
          }) => {
            const row = users.find((u) => u.id === where.id);
            if (!row) throw new Error('not found');
            Object.assign(row, data, { update_at: new Date() });
            return { ...row };
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where?: Record<string, unknown>;
            data: Partial<UserRow>;
          }) => {
            let count = 0;
            for (const row of users) {
              if (matchesUserWhere(row, where)) {
                Object.assign(row, data, { update_at: new Date() });
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
      role_info: {
        findFirst: vi.fn(
          async ({ where }: { where: { id?: number; is_del?: boolean } }) => {
            const found = roles.find(
              (r) =>
                (where.id === undefined || r.id === where.id) &&
                (where.is_del === undefined || r.is_del === where.is_del),
            );
            return found ? { id: found.id, role_name: found.role_name } : null;
          },
        ),
        findMany: vi.fn(
          async ({
            where,
          }: {
            where: { id?: { in?: number[] }; is_del?: boolean };
          }) =>
            roles
              .filter(
                (r) =>
                  (where.id?.in === undefined || where.id.in.includes(r.id)) &&
                  (where.is_del === undefined || r.is_del === where.is_del),
              )
              .sort((a, b) => a.id - b.id)
              .map((r) => ({ id: r.id, role_name: r.role_name })),
        ),
      },
      user_role_info: {
        findMany: vi.fn(
          async ({
            where,
            select,
          }: {
            where?: {
              user_id?: number | { in?: number[] };
              is_del?: boolean;
              role_info?: { is_del?: boolean };
            };
            select?: Record<string, unknown>;
          }) => {
            const matched = userRoles.filter((link) => {
              if (where?.is_del !== undefined && link.is_del !== where.is_del) {
                return false;
              }
              if (where?.user_id !== undefined) {
                if (typeof where.user_id === 'number') {
                  if (link.user_id !== where.user_id) return false;
                } else if (
                  where.user_id.in &&
                  !where.user_id.in.includes(link.user_id)
                ) {
                  return false;
                }
              }
              if (where?.role_info?.is_del !== undefined) {
                const role = roles.find((r) => r.id === link.role_id);
                if (!role || role.is_del !== where.role_info.is_del) {
                  return false;
                }
              }
              return true;
            });

            if (select && 'role_info' in select) {
              return matched
                .sort((a, b) => a.role_id - b.role_id || a.id - b.id)
                .map((link) => {
                  const role = roles.find((r) => r.id === link.role_id);
                  const permKeys = rolePermissions.get(link.role_id) ?? [];
                  return {
                    user_id: link.user_id,
                    role_info: role
                      ? {
                          id: role.id,
                          role_name: role.role_name,
                          role_permission_info: permKeys.map((key, idx) => ({
                            permission_info: {
                              id: idx + 1,
                              permission_name: key,
                              permission_type: 2,
                              permission_key: key,
                              icon: null,
                              route_path: null,
                              component_path: null,
                              parent_id: 0,
                              sort: idx + 1,
                            },
                          })),
                        }
                      : null,
                  };
                });
            }

            return matched
              .sort((a, b) => a.id - b.id)
              .map((link) => ({ id: link.id, role_id: link.role_id }));
          },
        ),
        createMany: vi.fn(
          async ({
            data,
          }: {
            data: Array<{
              user_id: number;
              role_id: number;
              create_at: Date;
              is_del: boolean;
              created_by: number | null;
            }>;
          }) => {
            for (const item of data) {
              userRoles.push({
                id: nextUserRoleId++,
                user_id: item.user_id,
                role_id: item.role_id,
                create_at: item.create_at,
                is_del: item.is_del,
                created_by: item.created_by,
                deleted_by: null,
              });
            }
            return { count: data.length };
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: {
              id?: { in?: number[] };
              user_id?: number;
              is_del?: boolean;
            };
            data: Partial<UserRoleRow>;
          }) => {
            let count = 0;
            for (const link of userRoles) {
              if (
                where.id?.in !== undefined &&
                !where.id.in.includes(link.id)
              ) {
                continue;
              }
              if (
                where.user_id !== undefined &&
                link.user_id !== where.user_id
              ) {
                continue;
              }
              if (where.is_del !== undefined && link.is_del !== where.is_del) {
                continue;
              }
              Object.assign(link, data);
              count += 1;
            }
            return { count };
          },
        ),
      },
      forget_admin_password: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: {
              random_temp?: string;
              is_del?: boolean;
              user_info?: { is_del?: boolean };
            };
          }) => {
            const matched = forgetTokens
              .filter((t) => {
                if (
                  where.random_temp !== undefined &&
                  t.random_temp !== where.random_temp
                ) {
                  return false;
                }
                if (where.is_del !== undefined && t.is_del !== where.is_del) {
                  return false;
                }
                if (where.user_info?.is_del !== undefined) {
                  const owner = users.find((u) => u.id === t.admin_id);
                  if (!owner || owner.is_del !== where.user_info.is_del) {
                    return false;
                  }
                }
                return true;
              })
              .sort((a, b) => b.id - a.id);
            return matched[0]
              ? {
                  id: matched[0].id,
                  admin_id: matched[0].admin_id,
                  create_at: matched[0].create_at,
                }
              : null;
          },
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              admin_id: number;
              random_temp: string;
              create_at: Date;
              is_del: boolean;
              created_by: number | null;
            };
          }) => {
            const row: ForgetPasswordRow = {
              id: nextForgetId++,
              admin_id: data.admin_id,
              random_temp: data.random_temp,
              create_at: data.create_at,
              is_del: data.is_del,
              created_by: data.created_by,
              deleted_by: null,
            };
            forgetTokens.push(row);
            return { id: row.id };
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id?: number; admin_id?: number; is_del?: boolean };
            data: Partial<ForgetPasswordRow>;
          }) => {
            let count = 0;
            for (const row of forgetTokens) {
              if (where.id !== undefined && row.id !== where.id) continue;
              if (
                where.admin_id !== undefined &&
                row.admin_id !== where.admin_id
              ) {
                continue;
              }
              if (where.is_del !== undefined && row.is_del !== where.is_del) {
                continue;
              }
              Object.assign(row, data);
              count += 1;
            }
            return { count };
          },
        ),
      },
    };
    mockPrisma.$transaction.mockImplementation(
      async <T>(cb: (tx: typeof mockPrisma) => Promise<T>): Promise<T> =>
        cb(mockPrisma),
    );

    const mockStorage = {
      save: vi.fn(async (input: StorageSaveInput) => {
        const key = `${input.folder}/2026-12/file-${storedFiles.size + 1}.${input.extension}`;
        const url = `/uploads/${key}`;
        storedFiles.set(key, { url, buffer: input.buffer });
        return { key, url };
      }),
      delete: vi.fn(async (key: string) => {
        storedFiles.delete(key);
      }),
    };

    const mockMail = {
      send: vi.fn(async (input: SendMailInput) => {
        sentMails.push(input);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .overrideProvider(STORAGE_SERVICE)
      .useValue(mockStorage)
      .overrideProvider(MAIL_SERVICE)
      .useValue(mockMail)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'admin', password: 'Admin123!' })
      .expect(200);
    adminToken = adminLogin.body.data.accessToken as string;

    const buyerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer', password: 'Buyer123!' })
      .expect(200);
    buyerToken = buyerLogin.body.data.accessToken as string;

    const addOnlyLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'add_only_staff', password: 'Admin123!' })
      .expect(200);
    addOnlyToken = addOnlyLogin.body.data.accessToken as string;
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('supports self-service profile update, avatar upload with magic/size validation, and password change', async () => {
    await request(app.getHttpServer())
      .patch('/users/me')
      .send({ nick_name: '未登录' })
      .expect(401);

    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({})
      .expect(400);

    // 显式 null 与不安全头像 URL 均必须返回 400
    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ nick_name: null })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ email: null })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ avatar: '//evil.com/pwn.png' })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ avatar: '/uploads/../../secret.png' })
      .expect(400);

    // 允许空字符串清空可选头像与邮箱
    const clearRes = await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ avatar: '' })
      .expect(200);
    expect(clearRes.body.data.avatar).toBe('');

    const profileRes = await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ nick_name: '买家新昵称', telephone: '13911112222' })
      .expect(200);
    expect(profileRes.body.data).toMatchObject({
      id: 2,
      account: 'buyer',
      nick_name: '买家新昵称',
      telephone: '13911112222',
    });
    expect('password' in profileRes.body.data).toBe(false);

    // 伪造图片应被魔数校验拒绝
    await request(app.getHttpServer())
      .post('/users/me/avatar')
      .set('Authorization', `Bearer ${buyerToken}`)
      .attach('avatar', Buffer.from('not-an-image'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(400);

    // 超大图片应返回 413
    await request(app.getHttpServer())
      .post('/users/me/avatar')
      .set('Authorization', `Bearer ${buyerToken}`)
      .attach('avatar', Buffer.concat([PNG_BYTES, Buffer.alloc(2048)]), {
        filename: 'big.png',
        contentType: 'image/png',
      })
      .expect(413);

    const avatarRes = await request(app.getHttpServer())
      .post('/users/me/avatar')
      .set('Authorization', `Bearer ${buyerToken}`)
      .attach('avatar', PNG_BYTES, {
        filename: 'avatar.png',
        contentType: 'image/png',
      })
      .expect(200);
    expect(avatarRes.body.data.avatar).toMatch(/^\/uploads\/avatars\/.*\.png$/);

    // 错误旧密码返回 400（不误导前端登出）
    await request(app.getHttpServer())
      .post('/users/me/password')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        current_password: 'WrongPassword',
        new_password: 'NewBuyer456!',
      })
      .expect(400);

    // 超过 bcrypt 72 UTF-8 字节（25 个中文=75 字节）的新密码必须返回 400
    await request(app.getHttpServer())
      .post('/users/me/password')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        current_password: 'Buyer123!',
        new_password: '密'.repeat(25),
      })
      .expect(400);

    // 正常改密后新密码可登录、旧密码失效
    await request(app.getHttpServer())
      .post('/users/me/password')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        current_password: 'Buyer123!',
        new_password: 'NewBuyer456!',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer', password: 'Buyer123!' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer', password: 'NewBuyer456!' })
      .expect(200);
  });

  it('completes password reset flow with anti-enumeration, single-use token, and expiration check', async () => {
    const userService = app.get(UserService);

    // 账号不存在或无邮箱均统一返回 200 accepted:true 且不发邮件
    const ghostRes = await request(app.getHttpServer())
      .post('/users/password-reset/request')
      .send({ account: 'nonexistent' })
      .expect(200);
    expect(ghostRes.body.data).toEqual({ accepted: true });

    const noEmailRes = await request(app.getHttpServer())
      .post('/users/password-reset/request')
      .send({ account: 'no_email_user' })
      .expect(200);
    expect(noEmailRes.body.data).toEqual({ accepted: true });
    await userService.flushPendingPasswordResetTasks();
    expect(sentMails).toHaveLength(0);

    // 有效账号发信且数据库仅存 36 位摘要，不存明文令牌
    await request(app.getHttpServer())
      .post('/users/password-reset/request')
      .send({ account: 'buyer' })
      .expect(200);
    await userService.flushPendingPasswordResetTasks();
    expect(sentMails).toHaveLength(1);
    const match = sentMails[0].text.match(/\?token=([A-Za-z0-9_-]+)/);
    expect(match).not.toBeNull();
    const rawToken = match![1];
    expect(forgetTokens).toHaveLength(1);
    expect(forgetTokens[0].random_temp).not.toBe(rawToken);
    expect(forgetTokens[0].random_temp).toHaveLength(36);

    // 超过 72 UTF-8 字节的新密码必须被拒绝，且不消耗重置令牌
    await request(app.getHttpServer())
      .post('/users/password-reset/confirm')
      .send({ token: rawToken, new_password: '密'.repeat(25) })
      .expect(400);

    // 确认重置成功
    const confirmRes = await request(app.getHttpServer())
      .post('/users/password-reset/confirm')
      .send({ token: rawToken, new_password: 'ResetPass789!' })
      .expect(200);
    expect(confirmRes.body.data).toEqual({ updated: true });

    // 重放同一令牌必须失败
    await request(app.getHttpServer())
      .post('/users/password-reset/confirm')
      .send({ token: rawToken, new_password: 'AnotherPass789!' })
      .expect(400);

    // 新密码登录成功
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer', password: 'ResetPass789!' })
      .expect(200);

    // 换绑邮箱后，原邮箱收到的重置令牌应立即失效
    await request(app.getHttpServer())
      .post('/users/password-reset/request')
      .send({ account: 'buyer' })
      .expect(200);
    await userService.flushPendingPasswordResetTasks();
    const tokenBeforeEmailChange = sentMails[sentMails.length - 1].text.match(
      /\?token=([A-Za-z0-9_-]+)/,
    )![1];
    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ email: 'buyer-new@example.com' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/users/password-reset/confirm')
      .send({ token: tokenBeforeEmailChange, new_password: 'StaleEmailPass1!' })
      .expect(400);

    // 历史超长账号（>50 <=255）找回密码请求不应被 DTO 截断为 400
    await request(app.getHttpServer())
      .post('/users/password-reset/request')
      .send({ account: 'legacy_long_account_'.repeat(5) })
      .expect(200);
    await userService.flushPendingPasswordResetTasks();

    // 过期令牌必须被拒绝
    await request(app.getHttpServer())
      .post('/users/password-reset/request')
      .send({ account: 'buyer' })
      .expect(200);
    await userService.flushPendingPasswordResetTasks();
    const expiredRawToken = sentMails[sentMails.length - 1].text.match(
      /\?token=([A-Za-z0-9_-]+)/,
    )![1];
    forgetTokens[forgetTokens.length - 1].create_at = new Date(
      Date.now() - 31 * 60 * 1000,
    );

    await request(app.getHttpServer())
      .post('/users/password-reset/confirm')
      .send({ token: expiredRawToken, new_password: 'ExpiredPass123!' })
      .expect(400);
  });

  it('enforces RBAC permissions and supports admin CRUD, avatar upload, role assignment, and soft-delete JWT revocation', async () => {
    // 买家访问管理端全部返回 403
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/admin/users')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ account: 'forbidden_u', password: 'Password123!' })
      .expect(403);
    await request(app.getHttpServer())
      .put('/admin/users/2/roles')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ role_ids: [1] })
      .expect(403);

    // 仅具 userInfo:add 无 userRoleInfo:saveRoleData 的运营不得通过 role_ids 越权创建超管
    await request(app.getHttpServer())
      .post('/admin/users')
      .set('Authorization', `Bearer ${addOnlyToken}`)
      .send({
        account: 'escalated_admin',
        password: 'StaffPassword1!',
        role_ids: [1],
      })
      .expect(403);

    // 同一角色不传 role_ids 时仍可正常创建默认 buyer 角色账号
    const addOnlyCreated = await request(app.getHttpServer())
      .post('/admin/users')
      .set('Authorization', `Bearer ${addOnlyToken}`)
      .send({
        account: 'normal_by_add_only',
        password: 'StaffPassword1!',
      })
      .expect(201);
    expect(addOnlyCreated.body.data.roles).toEqual([
      { id: 2, role_name: 'buyer' },
    ]);

    // 管理端显式 null 字段必须返回 400
    await request(app.getHttpServer())
      .post('/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        account: 'null_role_user',
        password: 'StaffPassword1!',
        role_ids: null,
      })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/admin/users/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ account: null })
      .expect(400);

    // 管理端上传头像
    const adminAvatar = await request(app.getHttpServer())
      .post('/admin/users/avatar')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('avatar', PNG_BYTES, {
        filename: 'staff.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(adminAvatar.body.data.url).toMatch(/^\/uploads\/avatars\/.*\.png$/);

    // 管理端新增用户（默认自动绑定 buyer 角色 ID=2）
    const createRes = await request(app.getHttpServer())
      .post('/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        account: 'staff01',
        password: 'StaffPassword1!',
        nick_name: '运营一号',
        telephone: '13700001111',
        email: 'staff01@example.com',
        avatar: adminAvatar.body.data.url,
      })
      .expect(201);
    const createdId = createRes.body.data.id as number;
    expect(createRes.body.data.roles).toEqual([{ id: 2, role_name: 'buyer' }]);
    expect('password' in createRes.body.data).toBe(false);

    // 重复账号返回 409
    await request(app.getHttpServer())
      .post('/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ account: 'staff01', password: 'StaffPassword2!' })
      .expect(409);

    // 管理端分页筛选与详情
    const pageRes = await request(app.getHttpServer())
      .get('/admin/users')
      .query({ account: 'staff', telephone: '137' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(pageRes.body.data.total).toBe(1);
    expect(pageRes.body.data.items[0].id).toBe(createdId);

    const detailRes = await request(app.getHttpServer())
      .get(`/admin/users/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detailRes.body.data.account).toBe('staff01');

    // 管理端更新资料（账号冲突 409 / 正常更新 200）
    await request(app.getHttpServer())
      .patch(`/admin/users/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ account: 'admin' })
      .expect(409);

    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/users/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nick_name: '资深运营', account: 'staff01_pro' })
      .expect(200);
    expect(updateRes.body.data).toMatchObject({
      id: createdId,
      account: 'staff01_pro',
      nick_name: '资深运营',
    });

    // 管理端查询与替换角色（禁止包含已软删角色 400、禁止清空自身全部角色 409）
    const rolesBefore = await request(app.getHttpServer())
      .get(`/admin/users/${createdId}/roles`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(rolesBefore.body.data).toEqual([{ id: 2, role_name: 'buyer' }]);

    await request(app.getHttpServer())
      .put(`/admin/users/${createdId}/roles`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role_ids: [4] })
      .expect(400);

    await request(app.getHttpServer())
      .put('/admin/users/1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role_ids: [] })
      .expect(409);

    const rolesAfter = await request(app.getHttpServer())
      .put(`/admin/users/${createdId}/roles`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role_ids: [3, 2, 3] })
      .expect(200);
    expect(rolesAfter.body.data).toEqual([
      { id: 2, role_name: 'buyer' },
      { id: 3, role_name: 'ops' },
    ]);

    // 禁止删除自己 409
    await request(app.getHttpServer())
      .delete('/admin/users/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    // 软删除买家后，买家已签发的 JWT 立即失效返回 401
    const delRes = await request(app.getHttpServer())
      .delete('/admin/users/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(delRes.body.data).toEqual({ id: 2, deleted: true });

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .get('/admin/users/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });
});
