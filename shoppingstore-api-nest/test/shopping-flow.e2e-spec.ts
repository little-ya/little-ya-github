import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { OrderStatus } from '../src/order/domain/order-status.enum.js';
import { OrderService } from '../src/order/services/order.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { InMemoryOrderTimeoutScheduler } from '../src/queue/in-memory-order-timeout.scheduler.js';
import { ORDER_TIMEOUT_SCHEDULER } from '../src/queue/order-timeout.interface.js';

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
  province: string;
  city: string;
  area: string;
  address_detail: string;
  is_del: boolean;
}

interface ProductRow {
  id: number;
  product_name: string;
  product_size: string;
  product_price: number;
  stock: number;
  product_detail: string;
  classfication_id: number;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
}

interface CartRow {
  id: number;
  product_id: number;
  user_id: number;
  selected: number;
  count: number;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
}

interface OrderDetailRow {
  id: number;
  order_id: number;
  product_id: number;
  product_count: number;
  product_price: string;
  is_del: boolean;
}

interface OrderRow {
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

describe('Buyer Shopping Flow: Login -> Cache -> Cart -> Checkout -> Order -> Timeout Cancel (e2e)', () => {
  let app: NestExpressApplication;
  let scheduler: InMemoryOrderTimeoutScheduler;
  let orderService: OrderService;
  let productDbReads = 0;

  let users: UserRow[];
  let addresses: AddressRow[];
  let products: ProductRow[];
  let carts: CartRow[];
  let orders: OrderRow[];
  let orderDetails: OrderDetailRow[];
  let nextCartId = 1;
  let nextOrderId = 1;
  let nextDetailId = 1;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'e2e-shopping-flow-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', 'memory');
    vi.stubEnv('QUEUE_DRIVER', 'memory');

    productDbReads = 0;
    nextCartId = 1;
    nextOrderId = 1;
    nextDetailId = 1;

    const passwordHash = await bcrypt.hash('pass123456', 4);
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

    addresses = [
      {
        id: 100,
        user_id: 10,
        receiver_name: 'Alice',
        receiver_phone: '13800001111',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
        is_del: false,
      },
    ];

    products = [
      {
        id: 1,
        product_name: '机械键盘',
        product_size: '87键',
        product_price: 299.5,
        stock: 10,
        product_detail: '热插拔红轴',
        classfication_id: 5,
        create_at: new Date('2026-12-01T00:00:00Z'),
        update_at: null,
        is_del: false,
      },
      {
        id: 2,
        product_name: '无线鼠标',
        product_size: '标准版',
        product_price: 99,
        stock: 5,
        product_detail: '低延迟双模',
        classfication_id: 5,
        create_at: new Date('2026-12-01T00:00:00Z'),
        update_at: null,
        is_del: false,
      },
    ];

    carts = [];
    orders = [];
    orderDetails = [];

    const hydrateCart = (row: CartRow) => {
      const p = products.find((item) => item.id === row.product_id)!;
      return {
        ...row,
        product_info: {
          id: p.id,
          product_name: p.product_name,
          product_size: p.product_size,
          product_price: p.product_price.toFixed(2),
          stock: p.stock,
          is_del: p.is_del,
          photo_info: [{ img_url: `/uploads/products/p${p.id}.png` }],
        },
      };
    };

    const hydrateOrder = (row: OrderRow) => {
      const addr = addresses.find((a) => a.id === row.address_id)!;
      const buyer = users.find((u) => u.id === row.user_id)!;
      const details = orderDetails
        .filter((d) => d.order_id === row.id && !d.is_del)
        .map((d) => {
          const p = products.find((item) => item.id === d.product_id)!;
          return {
            product_id: d.product_id,
            product_count: d.product_count,
            product_price: d.product_price,
            product_info: {
              id: p.id,
              product_name: p.product_name,
              product_size: p.product_size,
              is_del: p.is_del,
            },
          };
        });
      return {
        ...row,
        user_address: addr,
        user_info: {
          id: buyer.id,
          account: buyer.account,
          nick_name: buyer.nick_name,
        },
        order_detail_info: details,
      };
    };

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

        if (sql.includes('FROM user_address')) {
          const [addressId, userId] = vals as [number, number];
          return addresses
            .filter(
              (a) => a.id === addressId && a.user_id === userId && !a.is_del,
            )
            .map((a) => ({ id: a.id }));
        }

        if (sql.includes('FROM shopping_car')) {
          if (sql.includes('AND product_id =')) {
            const [userId, productId] = vals as [number, number];
            return carts
              .filter(
                (c) =>
                  c.user_id === userId &&
                  c.product_id === productId &&
                  !c.is_del,
              )
              .map((c) => ({ id: c.id, count: c.count, selected: c.selected }));
          }
          if (sql.includes('SELECT id, product_id, count, selected')) {
            const [userId] = vals as [number];
            return carts.filter((c) => c.user_id === userId && !c.is_del);
          }
          const [cartId, userId] = vals as [number, number];
          return carts
            .filter((c) => c.id === cartId && c.user_id === userId && !c.is_del)
            .map((c) => ({ id: c.id, product_id: c.product_id }));
        }

        if (sql.includes('FROM product_info') && sql.includes('IN (')) {
          const ids = vals as number[];
          return products
            .filter((p) => ids.includes(p.id) && !p.is_del)
            .map((p) => ({
              id: p.id,
              product_price: p.product_price.toFixed(2),
            }));
        }

        if (sql.includes('FROM product_info')) {
          const [productId] = vals as [number];
          return products
            .filter((p) => p.id === productId)
            .map((p) => ({ id: p.id, stock: p.stock, is_del: p.is_del }));
        }

        if (sql.includes('FROM order_info')) {
          const [orderNo] = vals as [string];
          return orders
            .filter((o) => o.order_no === orderNo && !o.is_del)
            .map((o) => ({
              id: o.id,
              order_no: o.order_no,
              user_id: o.user_id,
              order_status: o.order_status,
              order_status_code: o.order_status_code,
              stock_deducted: o.stock_deducted ? 1 : 0,
              create_at: o.create_at,
            }));
        }

        return [];
      }),
      $executeRaw: vi.fn(async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const vals = getSqlValues(sqlObj, rest);

        if (sql.includes('SET stock = stock -')) {
          const [qty, productId, minQty] = vals as [number, number, number];
          const p = products.find(
            (item) => item.id === productId && !item.is_del,
          );
          if (!p || p.stock < minQty) {
            return 0;
          }
          p.stock -= qty;
          return 1;
        }

        if (sql.includes('SET stock = stock +')) {
          const [qty, productId] = vals as [number, number];
          const p = products.find((item) => item.id === productId);
          if (!p) return 0;
          p.stock += qty;
          return 1;
        }

        return 0;
      }),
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
      },
      user_role_info: {
        findMany: vi.fn(async () => []),
      },
      product_info: {
        findFirst: vi.fn(
          async ({ where }: { where: { id: number; is_del?: boolean } }) => {
            productDbReads += 1;
            const p = products.find(
              (item) =>
                item.id === where.id &&
                (where.is_del === undefined || item.is_del === where.is_del),
            );
            if (!p) return null;
            return {
              ...p,
              product_price: p.product_price.toFixed(2),
              product_classfication: {
                id: 5,
                product_type: '外设数码',
                is_del: false,
              },
              photo_info: [{ id: p.id * 10, img_url: `/uploads/p${p.id}.png` }],
            };
          },
        ),
      },
      shopping_car: {
        findMany: vi.fn(
          async ({ where }: { where: { user_id: number; is_del: boolean } }) =>
            carts
              .filter(
                (c) => c.user_id === where.user_id && c.is_del === where.is_del,
              )
              .map(hydrateCart),
        ),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: {
              id?: number;
              user_id?: number;
              product_id?: number;
              is_del: boolean;
            };
          }) => {
            const row = carts.find(
              (c) =>
                (where.id === undefined || c.id === where.id) &&
                (where.user_id === undefined || c.user_id === where.user_id) &&
                (where.product_id === undefined ||
                  c.product_id === where.product_id) &&
                c.is_del === where.is_del,
            );
            return row ? hydrateCart(row) : null;
          },
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              user_id: number;
              product_id: number;
              count: number;
              selected: number;
              create_at: Date;
              is_del: boolean;
            };
          }) => {
            const row: CartRow = {
              id: nextCartId++,
              user_id: data.user_id,
              product_id: data.product_id,
              count: data.count,
              selected: data.selected,
              create_at: data.create_at,
              update_at: null,
              is_del: data.is_del,
            };
            carts.push(row);
            return { id: row.id };
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<CartRow>;
          }) => {
            const row = carts.find((c) => c.id === where.id)!;
            Object.assign(row, data, { update_at: new Date() });
            return row;
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: {
              id?: number | { in: number[] };
              user_id?: number;
              product_id?: number;
              is_del?: boolean;
            };
            data: Partial<CartRow>;
          }) => {
            let count = 0;
            for (const row of carts) {
              const idMatches =
                where.id === undefined
                  ? true
                  : typeof where.id === 'number'
                    ? row.id === where.id
                    : where.id.in.includes(row.id);
              const userMatches =
                where.user_id === undefined || row.user_id === where.user_id;
              const productMatches =
                where.product_id === undefined ||
                row.product_id === where.product_id;
              const delMatches =
                where.is_del === undefined || row.is_del === where.is_del;
              if (idMatches && userMatches && productMatches && delMatches) {
                Object.assign(row, data);
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
      order_info: {
        count: vi.fn(
          async ({
            where,
          }: {
            where: {
              is_del: boolean;
              user_id?: number;
              order_status_code?: number;
            };
          }) =>
            orders.filter(
              (o) =>
                o.is_del === where.is_del &&
                (where.user_id === undefined || o.user_id === where.user_id) &&
                (where.order_status_code === undefined ||
                  o.order_status_code === where.order_status_code),
            ).length,
        ),
        findMany: vi.fn(
          async ({
            where,
          }: {
            where: {
              is_del: boolean;
              user_id?: number;
              order_status_code?: number;
            };
          }) =>
            orders
              .filter(
                (o) =>
                  o.is_del === where.is_del &&
                  (where.user_id === undefined ||
                    o.user_id === where.user_id) &&
                  (where.order_status_code === undefined ||
                    o.order_status_code === where.order_status_code),
              )
              .map(hydrateOrder),
        ),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: {
              id?: number;
              order_no?: string;
              user_id?: number;
              is_del: boolean;
            };
          }) => {
            const row = orders.find(
              (o) =>
                (where.id === undefined || o.id === where.id) &&
                (where.order_no === undefined ||
                  o.order_no === where.order_no) &&
                (where.user_id === undefined || o.user_id === where.user_id) &&
                o.is_del === where.is_del,
            );
            return row ? hydrateOrder(row) : null;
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
              stock_deducted: boolean;
              create_at: Date;
              is_del: boolean;
              order_detail_info: {
                create: Array<{
                  product_id: number;
                  product_count: number;
                  product_price: string;
                }>;
              };
            };
          }) => {
            const orderRow: OrderRow = {
              id: nextOrderId++,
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
              stock_deducted: data.stock_deducted,
              create_at: data.create_at,
              update_at: null,
              is_del: data.is_del,
            };
            orders.push(orderRow);
            for (const line of data.order_detail_info.create) {
              orderDetails.push({
                id: nextDetailId++,
                order_id: orderRow.id,
                product_id: line.product_id,
                product_count: line.product_count,
                product_price: line.product_price,
                is_del: false,
              });
            }
            return hydrateOrder(orderRow);
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<OrderRow>;
          }) => {
            const row = orders.find((o) => o.id === where.id)!;
            Object.assign(row, data, {
              ...(data.order_status !== undefined
                ? { order_status_code: Number(data.order_status) }
                : {}),
              update_at: new Date(),
            });
            return row;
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
              .map((d) => ({
                product_id: d.product_id,
                product_count: d.product_count,
              })),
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

    scheduler = app.get<InMemoryOrderTimeoutScheduler>(ORDER_TIMEOUT_SCHEDULER);
    orderService = app.get(OrderService);
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('串联完整买家主链路：登录 -> 查商品(缓存命中/失效) -> 加购合并 -> 购物车结算下单 -> 查订单 -> 超时自动取消回补库存 + 支付撤回任务', async () => {
    // 1. 买家登录
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer_alice', password: 'pass123456' })
      .expect(200);
    const aliceToken = loginRes.body.data.accessToken as string;

    const bobLoginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'buyer_bob', password: 'pass123456' })
      .expect(200);
    const bobToken = bobLoginRes.body.data.accessToken as string;

    // 2. 查看商品详情：首次回源 DB，二次命中缓存
    const p1First = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(p1First.body.data.stock).toBe(10);
    expect(productDbReads).toBe(1);

    const p1Second = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(p1Second.body.data.stock).toBe(10);
    expect(productDbReads).toBe(1);

    // 3. 加入购物车（同商品两次加购自动合并数量）
    const addFirst = await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ product_id: 1, count: 1 })
      .expect(201);
    const cartItem1Id = addFirst.body.data.id as number;
    expect(addFirst.body.data.count).toBe(1);

    const addMerged = await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ product_id: 1, count: 2 })
      .expect(201);
    expect(addMerged.body.data.id).toBe(cartItem1Id);
    expect(addMerged.body.data.count).toBe(3);

    const addSecondProduct = await request(app.getHttpServer())
      .post('/cart/items')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ product_id: 2, count: 1 })
      .expect(201);
    const cartItem2Id = addSecondProduct.body.data.id as number;

    // 取消勾选商品 2，修改商品 1 数量为 2
    await request(app.getHttpServer())
      .patch(`/cart/items/${cartItem2Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ selected: false })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/cart/items/${cartItem1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ count: 2 })
      .expect(200);

    // 显式 null 参数不得绕过校验，统一返回 400
    const nullCountRes = await request(app.getHttpServer())
      .patch(`/cart/items/${cartItem1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ count: null })
      .expect(400);
    expect(nullCountRes.body).toEqual({
      code: 400,
      data: null,
      message: expect.any(String),
    });

    await request(app.getHttpServer())
      .patch(`/cart/items/${cartItem1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ selected: null })
      .expect(400);

    await request(app.getHttpServer())
      .post('/orders/from-cart')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ address_id: 100, cart_item_ids: null })
      .expect(400);

    // 跨用户隔离：Bob 不能操作 Alice 的购物车项
    const bobForbiddenCart = await request(app.getHttpServer())
      .delete(`/cart/items/${cartItem1Id}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);
    expect(bobForbiddenCart.body).toEqual({
      code: 404,
      data: null,
      message: '购物车商品不存在',
    });

    // 查看购物车汇总（仅勾选商品 1：2 * 299.5 = 599）
    const cartRes = await request(app.getHttpServer())
      .get('/cart')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(cartRes.body.data).toMatchObject({
      total_count: 3,
      selected_count: 2,
      selected_total_amount: 599,
    });

    // 4. 从购物车结算已勾选商品下单
    const checkoutRes = await request(app.getHttpServer())
      .post('/orders/from-cart')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ address_id: 100 })
      .expect(201);

    const orderNo = checkoutRes.body.data.order_no as string;
    expect(orderNo).toMatch(/^SO[0-9a-f]{32}$/);
    expect(checkoutRes.body.data.order_status).toBe(
      OrderStatus.PENDING_PAYMENT,
    );
    expect(checkoutRes.body.data.order_total_amount).toBe(599);

    // 验证：已结算项已软删，未勾选的商品 2 保留在购物车
    const cartAfterCheckout = await request(app.getHttpServer())
      .get('/cart')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(cartAfterCheckout.body.data.items).toHaveLength(1);
    expect(cartAfterCheckout.body.data.items[0].product_id).toBe(2);

    // 验证：下单已失效商品 1 详情缓存，再次查询读取最新扣减后库存 8
    const p1AfterCheckout = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(p1AfterCheckout.body.data.stock).toBe(8);
    expect(productDbReads).toBe(2);

    // 5. 查订单列表与详情
    const myOrdersRes = await request(app.getHttpServer())
      .get('/orders')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(myOrdersRes.body.data.total).toBe(1);
    expect(myOrdersRes.body.data.items[0].order_no).toBe(orderNo);

    const orderDetailRes = await request(app.getHttpServer())
      .get(`/orders/${orderNo}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(orderDetailRes.body.data.order_total_amount).toBe(599);

    // 6. 验证超时自动取消队列已入队，触发消费后自动取消、回补库存并失效商品缓存
    expect(scheduler.hasPending(orderNo)).toBe(true);
    // 模拟订单已超过 30 分钟支付时限（强制取消前会二次校验 create_at 截止点）
    orders.find((o) => o.order_no === orderNo)!.create_at = new Date(
      Date.now() - 60 * 60 * 1000,
    );
    const timeoutOutcome = await scheduler.consumePending(orderNo, (no) =>
      orderService.cancelExpiredOrder(no),
    );
    expect(timeoutOutcome).toEqual({
      cancelled: true,
      restoredProductIds: [1],
    });

    const cancelledOrderRes = await request(app.getHttpServer())
      .get(`/orders/${orderNo}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(cancelledOrderRes.body.data.order_status).toBe(
      OrderStatus.CANCELLED,
    );
    expect(cancelledOrderRes.body.data.cancel_at).toBeTruthy();

    const p1AfterCancel = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(p1AfterCancel.body.data.stock).toBe(10);
    expect(productDbReads).toBe(3);

    // 7. 再次指定 cart_item_ids 结算商品 2 并立即支付 -> 撤回超时任务且重入消费幂等无副作用
    const paidOrderRes = await request(app.getHttpServer())
      .post('/orders/from-cart')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ address_id: 100, cart_item_ids: [cartItem2Id] })
      .expect(201);
    const paidOrderNo = paidOrderRes.body.data.order_no as string;
    expect(scheduler.hasPending(paidOrderNo)).toBe(true);

    await request(app.getHttpServer())
      .post(`/orders/${paidOrderNo}/pay`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(scheduler.hasPending(paidOrderNo)).toBe(false);

    // 即使 Worker 收到延迟重投，已支付订单严格幂等不取消、不误回补库存
    const idempotentCheck = await orderService.cancelExpiredOrder(paidOrderNo);
    expect(idempotentCheck).toEqual({
      cancelled: false,
      restoredProductIds: [],
    });
    expect(products.find((p) => p.id === 2)?.stock).toBe(4);
  });
});
