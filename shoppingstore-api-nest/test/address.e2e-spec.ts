import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { MAX_USER_ADDRESSES } from '../src/address/address.constants.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

interface UserRow {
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

interface AddressRow {
  id: number;
  user_id: number;
  receiver_name: string;
  receiver_phone: string;
  is_default_address: boolean;
  is_checked: boolean;
  province: string;
  city: string;
  area: string;
  address_detail: string;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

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

function matchesAddressWhere(
  row: AddressRow,
  where: {
    id?: number | { not?: number };
    user_id?: number;
    is_del?: boolean;
    is_default_address?: boolean;
    is_checked?: boolean;
  },
): boolean {
  if (where.id !== undefined) {
    if (typeof where.id === 'number') {
      if (row.id !== where.id) return false;
    } else if (where.id.not !== undefined && row.id === where.id.not) {
      return false;
    }
  }
  if (where.user_id !== undefined && row.user_id !== where.user_id) {
    return false;
  }
  if (where.is_del !== undefined && row.is_del !== where.is_del) {
    return false;
  }
  if (
    where.is_default_address !== undefined &&
    row.is_default_address !== where.is_default_address
  ) {
    return false;
  }
  if (where.is_checked !== undefined && row.is_checked !== where.is_checked) {
    return false;
  }
  return true;
}

function sortByOrderBy(
  rows: AddressRow[],
  orderBy?: Array<Record<string, 'asc' | 'desc'>>,
): AddressRow[] {
  if (!orderBy?.length) {
    return rows;
  }
  return [...rows].sort((a, b) => {
    for (const clause of orderBy) {
      const [[field, dir]] = Object.entries(clause);
      const av = a[field as keyof AddressRow];
      const bv = b[field as keyof AddressRow];
      const an =
        av instanceof Date
          ? av.getTime()
          : typeof av === 'boolean'
            ? Number(av)
            : typeof av === 'number'
              ? av
              : -1;
      const bn =
        bv instanceof Date
          ? bv.getTime()
          : typeof bv === 'boolean'
            ? Number(bv)
            : typeof bv === 'number'
              ? bv
              : -1;
      if (an !== bn) {
        return dir === 'desc' ? bn - an : an - bn;
      }
    }
    return 0;
  });
}

describe('Address Module (e2e)', () => {
  let app: NestExpressApplication;
  let users: UserRow[];
  let addresses: AddressRow[];
  let nextAddressId = 1;
  let aliceToken: string;
  let bobToken: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'e2e-address-module-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', 'memory');
    vi.stubEnv('QUEUE_DRIVER', 'memory');

    nextAddressId = 1;
    const passwordHash = await bcrypt.hash('pass123', 4);
    users = [
      {
        id: 10,
        account: 'buyer_alice',
        password: passwordHash,
        nick_name: 'Alice',
        avatar: '/alice.png',
        telephone: '13800001111',
        email: 'alice@example.com',
        create_at: new Date('2026-12-01T00:00:00Z'),
        is_del: false,
      },
      {
        id: 20,
        account: 'buyer_bob',
        password: passwordHash,
        nick_name: 'Bob',
        avatar: '/bob.png',
        telephone: '13800002222',
        email: 'bob@example.com',
        create_at: new Date('2026-12-01T00:00:00Z'),
        is_del: false,
      },
    ];
    addresses = [];

    const mockPrisma: Record<string, unknown> = {
      $transaction: async <T>(
        fn: (tx: Record<string, unknown>) => Promise<T>,
      ): Promise<T> => fn(mockPrisma),
      $queryRaw: vi.fn(async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const vals = getSqlValues(sqlObj, rest);
        if (sql.includes('FROM user_info')) {
          const [userId] = vals as [number];
          return users
            .filter((u) => u.id === userId && !u.is_del)
            .map((u) => ({ id: u.id }));
        }
        return [];
      }),
      user_info: {
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { id?: number; account?: string; is_del?: boolean };
          }) =>
            users.find(
              (u) =>
                (where.id === undefined || u.id === where.id) &&
                (where.account === undefined || u.account === where.account) &&
                (where.is_del === undefined || u.is_del === where.is_del),
            ) ?? null,
        ),
      },
      user_role_info: {
        findMany: vi.fn(async () => []),
      },
      user_address: {
        count: vi.fn(
          async ({
            where,
          }: {
            where: Parameters<typeof matchesAddressWhere>[1];
          }) =>
            addresses.filter((row) => matchesAddressWhere(row, where)).length,
        ),
        findMany: vi.fn(
          async ({
            where,
            orderBy,
          }: {
            where: Parameters<typeof matchesAddressWhere>[1];
            orderBy?: Array<Record<string, 'asc' | 'desc'>>;
          }) =>
            sortByOrderBy(
              addresses.filter((row) => matchesAddressWhere(row, where)),
              orderBy,
            ),
        ),
        findFirst: vi.fn(
          async ({
            where,
            orderBy,
          }: {
            where: Parameters<typeof matchesAddressWhere>[1];
            orderBy?: Array<Record<string, 'asc' | 'desc'>>;
          }) => {
            const matched = sortByOrderBy(
              addresses.filter((row) => matchesAddressWhere(row, where)),
              orderBy,
            );
            return matched[0] ?? null;
          },
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: Omit<
              AddressRow,
              'id' | 'update_at' | 'updated_by' | 'deleted_by'
            >;
          }) => {
            const row: AddressRow = {
              id: nextAddressId++,
              ...data,
              update_at: null,
              updated_by: null,
              deleted_by: null,
            };
            addresses.push(row);
            return { ...row };
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<AddressRow>;
          }) => {
            const row = addresses.find((item) => item.id === where.id)!;
            Object.assign(row, data, { update_at: new Date() });
            return { ...row };
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: Parameters<typeof matchesAddressWhere>[1];
            data: Partial<AddressRow>;
          }) => {
            let count = 0;
            for (const row of addresses) {
              if (matchesAddressWhere(row, where)) {
                Object.assign(row, data, { update_at: new Date() });
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const aliceLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer_alice', password: 'pass123' })
      .expect(200);
    aliceToken = aliceLogin.body.data.accessToken as string;

    const bobLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer_bob', password: 'pass123' })
      .expect(200);
    bobToken = bobLogin.body.data.accessToken as string;
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('未登录访问收货地址接口统一返回 401', async () => {
    const res = await request(app.getHttpServer())
      .get('/addresses')
      .expect(401);
    expect(res.body).toEqual({
      code: 401,
      data: null,
      message: expect.any(String),
    });
  });

  it('完整覆盖增删改查、默认/选中唯一互斥切换与软删除后回落', async () => {
    // 1. 初始为空
    const initList = await request(app.getHttpServer())
      .get('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(initList.body).toEqual({ code: 0, data: [], message: 'ok' });

    const initDefault = await request(app.getHttpServer())
      .get('/addresses/default')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(initDefault.body).toEqual({ code: 0, data: null, message: 'ok' });

    const initChecked = await request(app.getHttpServer())
      .get('/addresses/checked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(initChecked.body).toEqual({ code: 0, data: null, message: 'ok' });

    // 2. 新增第一条（默认、未选中），自动 trim 空白
    const create1 = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: '  张三  ',
        receiver_phone: ' 13800138000 ',
        province: ' 广东省 ',
        city: ' 深圳市 ',
        area: ' 南山区 ',
        address_detail: ' 科技园 88 号 ',
        is_default_address: true,
      })
      .expect(201);
    const addr1Id = create1.body.data.id as number;
    expect(create1.body.data).toMatchObject({
      id: addr1Id,
      receiver_name: '张三',
      receiver_phone: '13800138000',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 88 号',
      is_default_address: true,
      is_checked: false,
    });
    expect(create1.body.data).not.toHaveProperty('user_id');

    // 3. 新增第二条（设为默认且选中）应自动取消第一条默认状态
    const create2 = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: '李四',
        receiver_phone: '0755-88886666',
        province: '上海市',
        city: '上海市',
        area: '浦东新区',
        address_detail: '张江高科 100 号',
        is_default_address: true,
        is_checked: true,
      })
      .expect(201);
    const addr2Id = create2.body.data.id as number;

    const listAfterCreate = await request(app.getHttpServer())
      .get('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(listAfterCreate.body.data).toHaveLength(2);
    expect(listAfterCreate.body.data[0]).toMatchObject({
      id: addr2Id,
      is_default_address: true,
      is_checked: true,
    });
    expect(listAfterCreate.body.data[1]).toMatchObject({
      id: addr1Id,
      is_default_address: false,
      is_checked: false,
    });

    // 4. 查询默认、选中与单条详情
    const defaultRes = await request(app.getHttpServer())
      .get('/addresses/default')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(defaultRes.body.data.id).toBe(addr2Id);

    const checkedRes = await request(app.getHttpServer())
      .get('/addresses/checked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(checkedRes.body.data.id).toBe(addr2Id);

    const detailRes = await request(app.getHttpServer())
      .get(`/addresses/${addr1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(detailRes.body.data.receiver_name).toBe('张三');

    // 5. PATCH 修改地址 1 并设为选中，自动取消地址 2 选中状态
    const patchRes = await request(app.getHttpServer())
      .patch(`/addresses/${addr1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ receiver_name: '王五', is_checked: true })
      .expect(200);
    expect(patchRes.body.data).toMatchObject({
      id: addr1Id,
      receiver_name: '王五',
      is_checked: true,
    });

    const checkedAfterPatch = await request(app.getHttpServer())
      .get('/addresses/checked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(checkedAfterPatch.body.data.id).toBe(addr1Id);

    // 6. 动作端点：POST /addresses/:id/default 与 POST /addresses/:id/check
    await request(app.getHttpServer())
      .post(`/addresses/${addr1Id}/default`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    const defaultAfterAction = await request(app.getHttpServer())
      .get('/addresses/default')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(defaultAfterAction.body.data.id).toBe(addr1Id);

    await request(app.getHttpServer())
      .post(`/addresses/${addr2Id}/check`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    const checkedAfterAction = await request(app.getHttpServer())
      .get('/addresses/checked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(checkedAfterAction.body.data.id).toBe(addr2Id);

    // 6.5 显式取消选中不干扰默认标记
    const uncheckRes = await request(app.getHttpServer())
      .patch(`/addresses/${addr2Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ is_checked: false })
      .expect(200);
    expect(uncheckRes.body.data.is_checked).toBe(false);

    const checkedAfterUncheck = await request(app.getHttpServer())
      .get('/addresses/checked')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(checkedAfterUncheck.body.data).toBeNull();

    // 7. 软删除地址 1 后不再可见，且默认地址回落为 null
    const deleteRes = await request(app.getHttpServer())
      .delete(`/addresses/${addr1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(deleteRes.body.data).toEqual({ id: addr1Id, deleted: true });

    await request(app.getHttpServer())
      .get(`/addresses/${addr1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/addresses/${addr1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(404);

    const defaultAfterDelete = await request(app.getHttpServer())
      .get('/addresses/default')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(defaultAfterDelete.body.data).toBeNull();
  });

  it('严格执行跨用户隔离，互不泄露也不干扰默认/选中状态', async () => {
    const aliceAddr = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: 'Alice',
        receiver_phone: '13800001111',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
        is_default_address: true,
        is_checked: true,
      })
      .expect(201);
    const aliceAddrId = aliceAddr.body.data.id as number;

    // Bob 尝试访问/修改/删除 Alice 地址全部返回 404
    await request(app.getHttpServer())
      .get(`/addresses/${aliceAddrId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/addresses/${aliceAddrId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ receiver_name: 'Hacker' })
      .expect(404);
    await request(app.getHttpServer())
      .post(`/addresses/${aliceAddrId}/default`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/addresses/${aliceAddrId}/check`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/addresses/${aliceAddrId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);

    // Bob 新建自己的默认/选中地址不得影响 Alice 的标记
    await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        receiver_name: 'Bob',
        receiver_phone: '13800002222',
        province: '北京市',
        city: '北京市',
        area: '朝阳区',
        address_detail: '望京 SOHO',
        is_default_address: true,
        is_checked: true,
      })
      .expect(201);

    const aliceDefault = await request(app.getHttpServer())
      .get('/addresses/default')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(aliceDefault.body.data.id).toBe(aliceAddrId);
  });

  it('拦截非法参数、显式 null、空更新体、非白名单字段与超数量上限', async () => {
    // 非法 ID
    await request(app.getHttpServer())
      .get('/addresses/abc')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(400);
    await request(app.getHttpServer())
      .get('/addresses/0')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(400);

    // 非法电话 / 纯空白 / 额外字段
    await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: '   ',
        receiver_phone: 'abc-def',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: 'Alice',
        receiver_phone: '13800\n138000',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: 'Alice',
        receiver_phone: '13800\t138000',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: 'Alice',
        receiver_phone: '13800001111',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
        user_id: 20,
      })
      .expect(400);

    // 创建一条合法地址，测试空 PATCH 和显式 null
    const created = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: 'Alice',
        receiver_phone: '13800001111',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
      })
      .expect(201);
    const id = created.body.data.id as number;

    await request(app.getHttpServer())
      .patch(`/addresses/${id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/addresses/${id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ receiver_name: null })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/addresses/${id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ is_default_address: null })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/addresses/${id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ is_checked: null })
      .expect(400);

    // 填满上限后继续创建返回 400
    for (let i = 1; i < MAX_USER_ADDRESSES; i += 1) {
      addresses.push({
        id: nextAddressId++,
        user_id: 10,
        receiver_name: `User${i}`,
        receiver_phone: '13800001111',
        is_default_address: false,
        is_checked: false,
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: `地址 ${i}`,
        create_at: new Date(),
        update_at: null,
        is_del: false,
        created_by: 10,
        updated_by: null,
        deleted_by: null,
      });
    }

    const overflowRes = await request(app.getHttpServer())
      .post('/addresses')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        receiver_name: 'Overflow',
        receiver_phone: '13800001111',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '第 51 条地址',
      })
      .expect(400);
    expect(overflowRes.body).toEqual({
      code: 400,
      data: null,
      message: `收货地址数量不能超过 ${MAX_USER_ADDRESSES} 条`,
    });
  });
});
