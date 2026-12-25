import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

interface StoredUser {
  id: number;
  account: string;
  nick_name: string;
  is_del: boolean;
}

interface StoredAddress {
  id: number;
  user_id: number;
  receiver_name: string;
  receiver_phone: string;
  province: string;
  city: string;
  area: string;
  address_detail: string;
  is_del: boolean;
}

interface StoredProduct {
  id: number;
  product_name: string;
  product_size: string;
  product_price: number;
  stock: number;
  is_del: boolean;
}

interface StoredOrder {
  id: number;
  order_no: string;
  user_id: number;
  address_id: number;
  order_total_amount: string;
  order_status: string;
  order_status_code: number;
  pay_at: Date | null;
  ship_at: Date | null;
  return_at: Date | null;
  finish_at: Date | null;
  cancel_at: Date | null;
  stock_deducted: boolean;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

interface StoredOrderDetail {
  id: number;
  order_id: number;
  product_id: number;
  product_count: number;
  product_price: string;
  create_at: Date;
  is_del: boolean;
  created_by: number | null;
  deleted_by: number | null;
}

describe('Order & AdminOrder (e2e)', () => {
  let app: NestExpressApplication;
  let uploadDir: string;
  let adminToken: string;
  let buyerToken: string;
  let otherBuyerToken: string;

  let users: StoredUser[];
  let addresses: StoredAddress[];
  let products: StoredProduct[];
  let orders: StoredOrder[];
  let orderDetails: StoredOrderDetail[];

  function buildMockPrisma() {
    const adminPermissionKeys = [
      'orderInfo:getListByPage',
      'orderInfo:update',
      'orderInfo:deleteById',
    ];

    const hydrateOrder = (o: StoredOrder) => ({
      ...o,
      user_address: addresses.find((a) => a.id === o.address_id)!,
      user_info: users.find((u) => u.id === o.user_id)!,
      order_detail_info: orderDetails
        .filter((d) => d.order_id === o.id && !d.is_del)
        .sort((a, b) => a.id - b.id)
        .map((d) => ({
          product_id: d.product_id,
          product_count: d.product_count,
          product_price: d.product_price,
          product_info: products.find((p) => p.id === d.product_id)!,
        })),
    });

    const matchOrder = (
      o: StoredOrder,
      where?: {
        id?: number;
        order_no?: string | { contains: string };
        user_id?: number;
        order_status_code?: number;
        is_del?: boolean;
      },
    ): boolean => {
      if (!where) return true;
      if (where.id !== undefined && o.id !== where.id) return false;
      if (where.user_id !== undefined && o.user_id !== where.user_id) {
        return false;
      }
      if (where.is_del !== undefined && o.is_del !== where.is_del) return false;
      if (
        where.order_status_code !== undefined &&
        o.order_status_code !== where.order_status_code
      ) {
        return false;
      }
      if (typeof where.order_no === 'string') {
        if (o.order_no !== where.order_no) return false;
      } else if (where.order_no?.contains) {
        if (!o.order_no.includes(where.order_no.contains)) return false;
      }
      return true;
    };

    const mockPrisma = {
      $transaction: vi.fn(),
      $queryRaw: vi.fn(
        async (
          stringsOrSql:
            TemplateStringsArray | { sql: string; values: unknown[] },
          ...values: unknown[]
        ) => {
          const isSqlObject =
            !Array.isArray(stringsOrSql) &&
            typeof stringsOrSql === 'object' &&
            stringsOrSql !== null &&
            'sql' in stringsOrSql;
          const sql = isSqlObject ? stringsOrSql.sql : stringsOrSql.join('?');
          const params = isSqlObject ? stringsOrSql.values : values;

          if (sql.includes('FROM user_info')) {
            const userId = Number(params[0]);
            const found = users.find((u) => u.id === userId && !u.is_del);
            return found ? [{ id: found.id }] : [];
          }

          if (sql.includes('FROM user_address')) {
            const addrId = Number(params[0]);
            const userId = Number(params[1]);
            const found = addresses.find(
              (a) => a.id === addrId && a.user_id === userId && !a.is_del,
            );
            return found ? [{ id: found.id }] : [];
          }

          if (
            sql.includes('SELECT id, is_del, stock') &&
            sql.includes('FROM product_info')
          ) {
            const prodId = Number(params[0]);
            const found = products.find((p) => p.id === prodId);
            return found
              ? [
                  {
                    id: found.id,
                    is_del: found.is_del ? 1 : 0,
                    stock: found.stock,
                  },
                ]
              : [];
          }

          if (sql.includes('SELECT id, product_price FROM product_info')) {
            const ids = params.map((v) => Number(v));
            return products
              .filter((p) => ids.includes(p.id) && !p.is_del)
              .map((p) => ({
                id: p.id,
                product_price: p.product_price.toFixed(2),
              }));
          }

          if (sql.includes('FROM order_info') && sql.includes('FOR UPDATE')) {
            const orderNo = String(params[0]);
            const found = orders.find(
              (o) => o.order_no === orderNo && !o.is_del,
            );
            return found
              ? [
                  {
                    id: found.id,
                    order_no: found.order_no,
                    user_id: found.user_id,
                    order_status: found.order_status,
                    order_status_code: found.order_status_code,
                    stock_deducted: found.stock_deducted ? 1 : 0,
                  },
                ]
              : [];
          }

          return [];
        },
      ),
      $executeRaw: vi.fn(
        async (
          strings: TemplateStringsArray,
          ...values: unknown[]
        ): Promise<number> => {
          const sql = strings.join('?');
          if (sql.includes('SET stock = stock -')) {
            const qty = Number(values[0]);
            const prodId = Number(values[1]);
            const minStock = Number(values[2]);
            const target = products.find(
              (p) => p.id === prodId && !p.is_del && p.stock >= minStock,
            );
            if (!target) return 0;
            target.stock -= qty;
            return 1;
          }
          if (sql.includes('SET stock = stock +')) {
            const qty = Number(values[0]);
            const prodId = Number(values[1]);
            const target = products.find((p) => p.id === prodId);
            if (!target) return 0;
            target.stock += qty;
            return 1;
          }
          return 0;
        },
      ),
      user_info: {
        findFirst: vi.fn(
          async ({ where }: { where: { id?: number; is_del?: boolean } }) =>
            users.find(
              (u) =>
                (where.id === undefined || u.id === where.id) &&
                (where.is_del === undefined || u.is_del === where.is_del),
            ) ?? null,
        ),
      },
      user_role_info: {
        findMany: vi.fn(async ({ where }: { where: { user_id: number } }) => {
          if (where.user_id !== 1) return [];
          return [
            {
              role_info: {
                role_name: '超级管理员',
                role_permission_info: adminPermissionKeys.map((key) => ({
                  permission_info: { permission_key: key },
                })),
              },
            },
          ];
        }),
      },
      order_info: {
        count: vi.fn(
          async ({ where }: { where?: Parameters<typeof matchOrder>[1] }) =>
            orders.filter((o) => matchOrder(o, where)).length,
        ),
        findMany: vi.fn(
          async ({
            where,
            skip = 0,
            take,
          }: {
            where?: Parameters<typeof matchOrder>[1];
            skip?: number;
            take?: number;
          }) => {
            const matched = orders
              .filter((o) => matchOrder(o, where))
              .sort(
                (a, b) =>
                  b.create_at.getTime() - a.create_at.getTime() || b.id - a.id,
              );
            const sliced =
              take === undefined
                ? matched.slice(skip)
                : matched.slice(skip, skip + take);
            return sliced.map(hydrateOrder);
          },
        ),
        findFirst: vi.fn(
          async ({ where }: { where?: Parameters<typeof matchOrder>[1] }) => {
            const found = orders.find((o) => matchOrder(o, where));
            return found ? hydrateOrder(found) : null;
          },
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              order_no: string;
              user_id: number;
              address_id: number;
              order_total_amount: string;
              order_status: string;
              stock_deducted?: boolean;
              create_at: Date;
              is_del: boolean;
              created_by: number;
              order_detail_info?: {
                create: Array<{
                  product_id: number;
                  product_count: number;
                  product_price: string;
                  create_at: Date;
                  is_del: boolean;
                  created_by: number;
                }>;
              };
            };
          }) => {
            const nextId =
              orders.reduce((max, item) => Math.max(max, item.id), 0) + 1;
            const created: StoredOrder = {
              id: nextId,
              order_no: data.order_no,
              user_id: data.user_id,
              address_id: data.address_id,
              order_total_amount: data.order_total_amount,
              order_status: data.order_status,
              order_status_code: Number(data.order_status),
              pay_at: null,
              ship_at: null,
              return_at: null,
              finish_at: null,
              cancel_at: null,
              stock_deducted: data.stock_deducted ?? false,
              create_at: data.create_at,
              update_at: null,
              is_del: false,
              created_by: data.created_by,
              updated_by: null,
              deleted_by: null,
            };
            orders.push(created);

            for (const item of data.order_detail_info?.create ?? []) {
              const nextDetailId =
                orderDetails.reduce((max, d) => Math.max(max, d.id), 0) + 1;
              orderDetails.push({
                id: nextDetailId,
                order_id: created.id,
                product_id: item.product_id,
                product_count: item.product_count,
                product_price: item.product_price,
                create_at: item.create_at,
                is_del: false,
                created_by: item.created_by,
                deleted_by: null,
              });
            }
            return hydrateOrder(created);
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<StoredOrder>;
          }) => {
            const target = orders.find((o) => o.id === where.id);
            if (!target) throw new Error('Order not found');
            Object.assign(target, data, {
              update_at: new Date(),
              ...(data.order_status !== undefined
                ? { order_status_code: Number(data.order_status) }
                : {}),
            });
            return target;
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where?: Parameters<typeof matchOrder>[1];
            data: Partial<StoredOrder>;
          }) => {
            let count = 0;
            for (const o of orders) {
              if (matchOrder(o, where)) {
                Object.assign(o, data, { update_at: new Date() });
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
      order_detail_info: {
        findMany: vi.fn(
          async ({ where }: { where: { order_id: number; is_del: boolean } }) =>
            orderDetails
              .filter(
                (d) =>
                  d.order_id === where.order_id && d.is_del === where.is_del,
              )
              .sort((a, b) => a.product_id - b.product_id),
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { order_id: number; is_del: boolean };
            data: Partial<StoredOrderDetail>;
          }) => {
            let count = 0;
            for (const d of orderDetails) {
              if (d.order_id === where.order_id && d.is_del === where.is_del) {
                Object.assign(d, data);
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
    };

    mockPrisma.$transaction.mockImplementation(
      async <T>(cb: (tx: typeof mockPrisma) => Promise<T>): Promise<T> => {
        // 模拟事务原子回滚：出错时恢复内存表快照
        const productSnapshot = products.map((p) => ({ ...p }));
        const orderSnapshot = orders.map((o) => ({ ...o }));
        const detailSnapshot = orderDetails.map((d) => ({ ...d }));
        try {
          return await cb(mockPrisma);
        } catch (err) {
          products.splice(0, products.length, ...productSnapshot);
          orders.splice(0, orders.length, ...orderSnapshot);
          orderDetails.splice(0, orderDetails.length, ...detailSnapshot);
          throw err;
        }
      },
    );

    return mockPrisma;
  }

  beforeEach(async () => {
    uploadDir = await mkdtemp(path.join(os.tmpdir(), 'order-e2e-uploads-'));
    vi.stubEnv('JWT_SECRET', 'e2e-order-jwt-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('UPLOAD_DIR', uploadDir);
    vi.stubEnv('UPLOAD_PUBLIC_PREFIX', '/uploads');

    users = [
      { id: 1, account: 'admin', nick_name: '管理员', is_del: false },
      { id: 2, account: 'buyer01', nick_name: '张三', is_del: false },
      { id: 3, account: 'buyer02', nick_name: '李四', is_del: false },
    ];
    addresses = [
      {
        id: 10,
        user_id: 2,
        receiver_name: '张三',
        receiver_phone: '13800138000',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园路 1 号',
        is_del: false,
      },
      {
        id: 20,
        user_id: 3,
        receiver_name: '李四',
        receiver_phone: '13900139000',
        province: '浙江省',
        city: '杭州市',
        area: '西湖区',
        address_detail: '文三路 8 号',
        is_del: false,
      },
    ];
    products = [
      {
        id: 1,
        product_name: '三只松鼠坚果礼盒',
        product_size: '1斤',
        product_price: 19.99,
        stock: 5,
        is_del: false,
      },
      {
        id: 2,
        product_name: '无线蓝牙耳机',
        product_size: '标准版',
        product_price: 100,
        stock: 2,
        is_del: false,
      },
      {
        id: 3,
        product_name: '已下架测试商品',
        product_size: '1件',
        product_price: 50,
        stock: 10,
        is_del: true,
      },
    ];
    orders = [];
    orderDetails = [];

    const mockPrisma = buildMockPrisma();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const jwtService = app.get(JwtService);
    adminToken = jwtService.sign({ sub: 1, account: 'admin' });
    buyerToken = jwtService.sign({ sub: 2, account: 'buyer01' });
    otherBuyerToken = jwtService.sign({ sub: 3, account: 'buyer02' });
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
    if (uploadDir) {
      await rm(uploadDir, { recursive: true, force: true });
    }
  });

  it('enforces JWT auth on /orders and RBAC permissions on /admin/orders', async () => {
    const server = request(app.getHttpServer());
    await server.get('/orders').expect(401);
    await server.post('/orders').send({}).expect(401);
    await server.get('/admin/orders').expect(401);

    const admin403 = await server
      .get('/admin/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(403);
    expect(admin403.headers['x-request-id']).toBeTruthy();
    expect(admin403.body).toEqual({
      code: 403,
      data: null,
      message: expect.any(String),
    });
    await server
      .get('/admin/orders/SO000000000001')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(403);
    await server
      .post('/admin/orders/SO000000000001/ship')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(403);
    await server
      .post('/admin/orders/SO000000000001/cancel')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(403);
    await server
      .delete('/admin/orders/SO000000000001')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(403);
  });

  it('validates DTOs, blocks foreign address / deleted product / insufficient stock with full rollback', async () => {
    const server = request(app.getHttpServer());

    // 空 items / 重复商品 / 非法字段 / 非法 orderNo -> 400
    await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ address_id: 10, items: [] })
      .expect(400);

    await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [
          { product_id: 1, product_count: 1 },
          { product_id: 1, product_count: 1 },
        ],
      })
      .expect(400);

    await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        order_total_amount: 0.01,
        items: [{ product_id: 1, product_count: 1 }],
      })
      .expect(400);

    await server
      .get('/orders/bad%20order')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(400);

    // 借用他人地址 -> 400
    await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 20,
        items: [{ product_id: 1, product_count: 1 }],
      })
      .expect(400);

    // 已下架商品 -> 400
    await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [{ product_id: 3, product_count: 1 }],
      })
      .expect(400);

    // 多商品下单第二项库存不足 -> 409 且第一项已扣库存必须完整回滚
    await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [
          { product_id: 1, product_count: 2 },
          { product_id: 2, product_count: 99 },
        ],
      })
      .expect(409);

    expect(products[0].stock).toBe(5);
    expect(products[1].stock).toBe(2);
    expect(orders).toHaveLength(0);
  });

  it('completes full order lifecycle (create -> pay -> ship -> confirm -> admin delete) and isolates buyer ownership', async () => {
    const server = request(app.getHttpServer());

    // 1. 买家下单
    const createRes = await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [
          { product_id: 2, product_count: 1 },
          { product_id: 1, product_count: 3 },
        ],
      })
      .expect(201);

    expect(createRes.body.code).toBe(0);
    const created = createRes.body.data;
    expect(created).not.toHaveProperty('id');
    expect(created.order_no).toMatch(/^SO[0-9a-f]{32}$/);
    expect(created.order_status).toBe(0);
    expect(created.order_status_label).toBe('待付款');
    expect(created.order_total_amount).toBe(159.97);
    expect(products[0].stock).toBe(2);
    expect(products[1].stock).toBe(1);

    const orderNo = created.order_no as string;

    // 1.5 买家本人与管理员查询订单详情 -> 200
    const buyerDetail = await server
      .get(`/orders/${orderNo}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(buyerDetail.body.data.order_no).toBe(orderNo);
    expect(buyerDetail.body.data.items).toHaveLength(2);

    const adminDetail = await server
      .get(`/admin/orders/${orderNo}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDetail.body.data.buyer).toMatchObject({
      id: 2,
      account: 'buyer01',
    });

    // 2. 其他买家访问/操作该订单统一返回 404
    await server
      .get(`/orders/${orderNo}`)
      .set('Authorization', `Bearer ${otherBuyerToken}`)
      .expect(404);
    await server
      .post(`/orders/${orderNo}/pay`)
      .set('Authorization', `Bearer ${otherBuyerToken}`)
      .expect(404);

    // 3. 待付款直接发货 / 确认收货 / 退货 / 管理员删除 -> 409
    await server
      .post(`/admin/orders/${orderNo}/ship`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    await server
      .post(`/orders/${orderNo}/confirm`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(409);
    await server
      .delete(`/admin/orders/${orderNo}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    // 4. 买家支付 (0 -> 1)
    const payRes = await server
      .post(`/orders/${orderNo}/pay`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(payRes.body.data.order_status).toBe(1);
    expect(payRes.body.data.order_status_label).toBe('待发货');
    expect(payRes.body.data.pay_at).toBeTruthy();

    // 重复支付 -> 409
    await server
      .post(`/orders/${orderNo}/pay`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(409);

    // 5. 管理员发货 (1 -> 2)
    const shipRes = await server
      .post(`/admin/orders/${orderNo}/ship`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(shipRes.body.data.order_status).toBe(2);
    expect(shipRes.body.data.ship_at).toBeTruthy();
    expect(shipRes.body.data.buyer).toMatchObject({
      id: 2,
      account: 'buyer01',
    });

    // 已发货不允许取消 -> 409
    await server
      .post(`/orders/${orderNo}/cancel`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(409);

    // 6. 买家确认收货 (2 -> 4)
    const confirmRes = await server
      .post(`/orders/${orderNo}/confirm`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(confirmRes.body.data.order_status).toBe(4);
    expect(confirmRes.body.data.order_status_label).toBe('已完成');
    expect(confirmRes.body.data.finish_at).toBeTruthy();

    // 7. 分页筛选查询（买家侧 & 管理侧）
    const myList = await server
      .get(`/orders?order_status=4&order_no=${orderNo.slice(0, 10)}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(myList.body.data.total).toBe(1);

    const adminList = await server
      .get('/admin/orders?user_id=2&order_status=4')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminList.body.data.total).toBe(1);

    // 8. 终态软删除 -> 200 且明细级联软删
    await server
      .delete(`/admin/orders/${orderNo}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({
        code: 0,
        data: { order_no: orderNo, deleted: true },
        message: 'ok',
      });

    await server
      .get(`/admin/orders/${orderNo}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    expect(orderDetails.every((d) => d.is_del)).toBe(true);
  });

  it('restores stock on cancel (pending & paid) and return (shipped), rejecting repeat transitions', async () => {
    const server = request(app.getHttpServer());

    // 1. 待付款取消回补库存
    const pendingRes = await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [{ product_id: 1, product_count: 2 }],
      })
      .expect(201);
    expect(products[0].stock).toBe(3);

    const cancelRes = await server
      .post(`/orders/${pendingRes.body.data.order_no}/cancel`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(cancelRes.body.data.order_status).toBe(5);
    expect(cancelRes.body.data.cancel_at).toBeTruthy();
    expect(products[0].stock).toBe(5);

    // 二次取消 -> 409，不再重复回补库存
    await server
      .post(`/orders/${pendingRes.body.data.order_no}/cancel`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(409);
    expect(products[0].stock).toBe(5);

    // 2. 已支付 → 管理员取消回补库存
    const paidRes = await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [{ product_id: 2, product_count: 2 }],
      })
      .expect(201);
    expect(products[1].stock).toBe(0);

    await server
      .post(`/orders/${paidRes.body.data.order_no}/pay`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    await server
      .post(`/admin/orders/${paidRes.body.data.order_no}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(products[1].stock).toBe(2);

    // 3. 已发货 → 买家退货 (2 -> 3) 回补库存
    const shippedRes = await server
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 10,
        items: [{ product_id: 2, product_count: 1 }],
      })
      .expect(201);
    expect(products[1].stock).toBe(1);

    const shippedNo = shippedRes.body.data.order_no as string;
    await server
      .post(`/orders/${shippedNo}/pay`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    await server
      .post(`/admin/orders/${shippedNo}/ship`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const returnRes = await server
      .post(`/orders/${shippedNo}/return`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(returnRes.body.data.order_status).toBe(3);
    expect(returnRes.body.data.order_status_label).toBe('已退货');
    expect(returnRes.body.data.return_at).toBeTruthy();
    expect(products[1].stock).toBe(2);

    // 4. 新旧订单混合：历史未扣库存订单（stock_deducted=false）取消与退货不得凭空增加库存
    orders.push(
      {
        id: 9001,
        order_no: 'SO000000009001',
        user_id: 2,
        address_id: 10,
        order_total_amount: '39.98',
        order_status: '1',
        order_status_code: 1,
        pay_at: null,
        ship_at: null,
        return_at: null,
        finish_at: null,
        cancel_at: null,
        stock_deducted: false,
        create_at: new Date('2024-01-01T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 9002,
        order_no: 'SO000000009002',
        user_id: 2,
        address_id: 10,
        order_total_amount: '100.00',
        order_status: '2',
        order_status_code: 2,
        pay_at: null,
        ship_at: null,
        return_at: null,
        finish_at: null,
        cancel_at: null,
        stock_deducted: false,
        create_at: new Date('2024-01-02T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
    );
    orderDetails.push(
      {
        id: 9001,
        order_id: 9001,
        product_id: 1,
        product_count: 2,
        product_price: '19.99',
        create_at: new Date('2024-01-01T00:00:00Z'),
        is_del: false,
        created_by: null,
        deleted_by: null,
      },
      {
        id: 9002,
        order_id: 9002,
        product_id: 2,
        product_count: 1,
        product_price: '100.00',
        create_at: new Date('2024-01-02T00:00:00Z'),
        is_del: false,
        created_by: null,
        deleted_by: null,
      },
    );

    const legacyCancelRes = await server
      .post('/orders/SO000000009001/cancel')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(legacyCancelRes.body.data.order_status).toBe(5);
    expect(products[0].stock).toBe(5); // 保持 5，不得涨为 7

    const legacyReturnRes = await server
      .post('/orders/SO000000009002/return')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(legacyReturnRes.body.data.order_status).toBe(3);
    expect(products[1].stock).toBe(2); // 保持 2，不得涨为 3
  });

  it('redacts mismatched address PII on all buyer endpoints while preserving admin visibility', async () => {
    const server = request(app.getHttpServer());

    // 历史异常订单：属于 buyer01 (user_id=2)，但关联了 buyer02 (user_id=3) 的收货地址 id=20
    orders.push({
      id: 9500,
      order_no: 'SO000000009500',
      user_id: 2,
      address_id: 20,
      order_total_amount: '19.99',
      order_status: '0',
      order_status_code: 0,
      pay_at: null,
      ship_at: null,
      return_at: null,
      finish_at: null,
      cancel_at: null,
      stock_deducted: false,
      create_at: new Date('2024-01-03T00:00:00Z'),
      update_at: null,
      is_del: false,
      created_by: null,
      updated_by: null,
      deleted_by: null,
    });
    orderDetails.push({
      id: 9500,
      order_id: 9500,
      product_id: 1,
      product_count: 1,
      product_price: '19.99',
      create_at: new Date('2024-01-03T00:00:00Z'),
      is_del: false,
      created_by: null,
      deleted_by: null,
    });

    const listRes = await server
      .get('/orders?order_no=SO000000009500')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(listRes.body.data.items[0].address).toBeNull();
    expect(JSON.stringify(listRes.body)).not.toContain('李四');
    expect(JSON.stringify(listRes.body)).not.toContain('13900139000');
    expect(JSON.stringify(listRes.body)).not.toContain('文三路 8 号');

    const detailRes = await server
      .get('/orders/SO000000009500')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(detailRes.body.data.address).toBeNull();
    expect(JSON.stringify(detailRes.body)).not.toContain('13900139000');

    const cancelRes = await server
      .post('/orders/SO000000009500/cancel')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(cancelRes.body.data.order_status).toBe(5);
    expect(cancelRes.body.data.address).toBeNull();
    expect(JSON.stringify(cancelRes.body)).not.toContain('李四');

    // RBAC 管理员仍可查看原始关联地址用于审计排查
    const adminDetailRes = await server
      .get('/admin/orders/SO000000009500')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDetailRes.body.data.address).toMatchObject({
      id: 20,
      receiver_name: '李四',
      receiver_phone: '13900139000',
    });
  });

  it('exposes /orders and /admin/orders endpoints in Swagger OpenAPI document', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    expect(res.body.paths['/orders']).toBeDefined();
    expect(res.body.paths['/orders/{orderNo}']).toBeDefined();
    expect(res.body.paths['/orders/{orderNo}/pay']).toBeDefined();
    expect(res.body.paths['/orders/{orderNo}/cancel']).toBeDefined();
    expect(res.body.paths['/orders/{orderNo}/confirm']).toBeDefined();
    expect(res.body.paths['/orders/{orderNo}/return']).toBeDefined();
    expect(res.body.paths['/admin/orders']).toBeDefined();
    expect(res.body.paths['/admin/orders/{orderNo}']).toBeDefined();
    expect(res.body.paths['/admin/orders/{orderNo}/ship']).toBeDefined();
    expect(res.body.paths['/admin/orders/{orderNo}/cancel']).toBeDefined();
  });
});
