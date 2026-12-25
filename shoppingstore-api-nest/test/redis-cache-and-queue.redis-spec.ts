import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import { config as loadDotenv } from 'dotenv';
import { Redis } from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { validateRedisUrl } from '../src/cache/cache-config.js';
import { CACHE_SERVICE } from '../src/cache/cache.interface.js';
import {
  buildProductDetailCacheKey,
  ProductDetailCacheService,
} from '../src/cache/product-detail-cache.service.js';
import { RedisCacheService } from '../src/cache/redis-cache.service.js';
import { OrderStatus } from '../src/order/domain/order-status.enum.js';
import { OrderService } from '../src/order/services/order.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { BullMqOrderTimeoutScheduler } from '../src/queue/bullmq-order-timeout.scheduler.js';
import { ORDER_TIMEOUT_SCHEDULER } from '../src/queue/order-timeout.interface.js';
import { buildOrderTimeoutJobId } from '../src/queue/queue-config.js';

loadDotenv({ path: '.env' });

function redisDatabase(url: string): string {
  const parsed = new URL(url);
  const path = parsed.pathname || '/';
  if (
    !/^rediss?:\/\/[^/?#]+(?:\/[0-9]*)?$/.test(url) ||
    !Number.isSafeInteger(Number(path.slice(1)))
  ) {
    throw new Error('Redis 集成测试仅支持数字库号，不允许 URL 查询参数或片段');
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const normalizedHost = ['127.0.0.1', 'localhost', '[::1]'].includes(host)
    ? 'localhost'
    : host;
  return (
    normalizedHost + ':' + (parsed.port || '6379') + '/' + Number(path.slice(1))
  );
}

function resolveIsolatedRedisTestUrl(): string {
  const raw = process.env.REDIS_TEST_URL?.trim();
  if (!raw) {
    throw new Error(
      '请先通过 Docker 启动本地 Redis（docker run -d --name shoppingstore-redis -p 127.0.0.1:6379:6379 redis:7-alpine），并在 .env 或环境变量中配置独立测试库 REDIS_TEST_URL=redis://127.0.0.1:6379/15',
    );
  }
  const validated = validateRedisUrl(raw, 'REDIS_TEST_URL');
  const testDb = redisDatabase(validated);
  if (testDb.endsWith('/0')) {
    throw new Error(
      'REDIS_TEST_URL 禁止使用默认 DB 0，请指定独立测试库（例如 redis://127.0.0.1:6379/15）',
    );
  }
  const appRedis = process.env.REDIS_URL?.trim();
  if (appRedis && redisDatabase(validateRedisUrl(appRedis)) === testDb) {
    throw new Error('REDIS_TEST_URL 不能与 REDIS_URL 指向同一个 Redis 库');
  }
  return validated;
}

describe('Redis test isolation', () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([
    'redis://localhost/00',
    'redis://localhost/15?db=0',
    'redis://localhost/15',
    'redis://127.0.0.1/15',
  ])('rejects unsafe target %s', (url) => {
    vi.stubEnv('REDIS_URL', 'redis://localhost:6379/15');
    vi.stubEnv('REDIS_TEST_URL', url);
    expect(() => resolveIsolatedRedisTestUrl()).toThrow();
  });
});

async function waitForCondition(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 10_000,
  intervalMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`等待条件成立超时 (${timeoutMs}ms)`);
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

describe('Real Redis Cache & BullMQ Delayed Cancel Integration', () => {
  const redisTestUrl = resolveIsolatedRedisTestUrl();
  const runId = randomUUID().slice(0, 8);
  const keyPrefix = `ss_test_${runId}:`;
  const bullmqPrefix = `ss_bull_${runId}`;

  let rawRedis: Redis;
  let app: NestExpressApplication;
  let productDbReads = 0;

  let products: Array<{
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
  }>;

  let orders: Array<{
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
  }>;

  let orderDetails: Array<{
    id: number;
    order_id: number;
    product_id: number;
    product_count: number;
    product_price: string;
    is_del: boolean;
  }>;

  let buyerToken: string;

  beforeAll(async () => {
    rawRedis = new Redis(redisTestUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3_000,
    });
    const pong = await rawRedis.ping();
    expect(pong).toBe('PONG');

    vi.stubEnv('JWT_SECRET', 'redis-integration-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('REDIS_URL', redisTestUrl);
    vi.stubEnv('REDIS_KEY_PREFIX', keyPrefix);
    vi.stubEnv('CACHE_DRIVER', 'redis');
    vi.stubEnv('PRODUCT_CACHE_TTL_SECONDS', '120');
    vi.stubEnv('PRODUCT_CACHE_JITTER_SECONDS', '10');
    vi.stubEnv('PRODUCT_NULL_CACHE_TTL_SECONDS', '20');
    vi.stubEnv('QUEUE_DRIVER', 'bullmq');
    vi.stubEnv('BULLMQ_PREFIX', bullmqPrefix);
    vi.stubEnv('ORDER_CANCEL_TIMEOUT_MS', '1200');

    const passwordHash = await bcrypt.hash('pass123456', 4);
    const buyer = {
      id: 10,
      account: 'redis_buyer',
      password: passwordHash,
      nick_name: 'Redis测试买家',
      avatar: '/buyer.png',
      telephone: '13800009999',
      email: 'redis@example.com',
      create_at: new Date('2026-12-01T00:00:00Z'),
      is_del: false,
    };
    const address = {
      id: 100,
      user_id: 10,
      receiver_name: '张三',
      receiver_phone: '13800009999',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 1 号',
      is_del: false,
    };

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
    ];
    orders = [];
    orderDetails = [];
    let nextOrderId = 1;
    let nextDetailId = 1;

    const hydrateOrder = (row: (typeof orders)[number]) => ({
      ...row,
      user_address: address,
      user_info: {
        id: buyer.id,
        account: buyer.account,
        nick_name: buyer.nick_name,
      },
      order_detail_info: orderDetails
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
        }),
    });

    let txMutex: Promise<unknown> = Promise.resolve();
    const mockPrisma: Record<string, unknown> = {
      // 模拟 InnoDB SELECT ... FOR UPDATE 事务行锁串行化，验证并发重复消费幂等性
      $transaction: async <T>(
        fn: (tx: Record<string, unknown>) => Promise<T>,
      ): Promise<T> => {
        const run = txMutex.then(() => fn(mockPrisma));
        txMutex = run.catch(() => undefined);
        return run;
      },
      $queryRaw: vi.fn(async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const vals = getSqlValues(sqlObj, rest);

        if (sql.includes('FROM user_info')) {
          const [userId] = vals as [number];
          return userId === buyer.id && !buyer.is_del ? [{ id: buyer.id }] : [];
        }
        if (sql.includes('FROM user_address')) {
          const [addressId, userId] = vals as [number, number];
          return addressId === address.id && userId === address.user_id
            ? [{ id: address.id }]
            : [];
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
          if (!p || p.stock < minQty) return 0;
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
            if (where.id !== undefined && where.id !== buyer.id) return null;
            if (where.account !== undefined && where.account !== buyer.account)
              return null;
            return buyer;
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
              photo_info: [],
            };
          },
        ),
      },
      order_info: {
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
            const orderRow = {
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
            data: Partial<(typeof orders)[number]>;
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

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ account: 'redis_buyer', password: 'pass123456' })
      .expect(200);
    buyerToken = loginRes.body.data.accessToken as string;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (rawRedis) {
      for (const pattern of [`${keyPrefix}*`, `${bullmqPrefix}:*`]) {
        const keys = await rawRedis.keys(pattern);
        if (keys.length > 0) {
          await rawRedis.del(...keys);
        }
      }
      await rawRedis.quit();
    }
    vi.unstubAllEnvs();
  });

  it('真实 Redis 验证商品详情缓存命中、TTL、负缓存防穿透与主动失效', async () => {
    const cacheService = app.get<RedisCacheService>(CACHE_SERVICE);
    expect(cacheService).toBeInstanceOf(RedisCacheService);

    const productKey = `${keyPrefix}${buildProductDetailCacheKey(1)}`;
    const missKey = `${keyPrefix}${buildProductDetailCacheKey(40404)}`;

    // 首次读取商品 1：回源 DB 并写入真实 Redis
    const first = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(first.body.data.stock).toBe(10);
    expect(productDbReads).toBe(1);

    const ttl = await rawRedis.ttl(productKey);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(130);

    // 二次读取商品 1：直接命中真实 Redis，不回源 DB
    const second = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(second.body.data.stock).toBe(10);
    expect(productDbReads).toBe(1);

    // 读取不存在商品 40404：写入短 TTL 负缓存，二次不回源 DB
    await request(app.getHttpServer()).get('/products/40404').expect(404);
    expect(productDbReads).toBe(2);
    const missTtl = await rawRedis.ttl(missKey);
    expect(missTtl).toBeGreaterThan(0);
    expect(missTtl).toBeLessThanOrEqual(20);

    await request(app.getHttpServer()).get('/products/40404').expect(404);
    expect(productDbReads).toBe(2);

    // 主动失效后 Redis 键立即消失
    const detailCache = app.get(ProductDetailCacheService);
    await detailCache.invalidate(1);
    expect(await rawRedis.exists(productKey)).toBe(0);
  });

  it('真实 BullMQ 延时任务到期自动取消待付款订单、回补库存并失效商品缓存', async () => {
    const productKey = `${keyPrefix}${buildProductDetailCacheKey(1)}`;

    // 预热缓存
    await request(app.getHttpServer()).get('/products/1').expect(200);
    expect(await rawRedis.exists(productKey)).toBe(1);

    // 下单购买 2 件（库存 10 -> 8），立即失效商品详情缓存并向真实 BullMQ 投递延时任务
    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 100,
        items: [{ product_id: 1, product_count: 2 }],
      })
      .expect(201);
    const orderNo = createRes.body.data.order_no as string;
    expect(products[0].stock).toBe(8);
    expect(await rawRedis.exists(productKey)).toBe(0);

    const scheduler = app.get<BullMqOrderTimeoutScheduler>(
      ORDER_TIMEOUT_SCHEDULER,
    );
    const queuedJob = await scheduler
      .getQueue()
      .getJob(buildOrderTimeoutJobId(orderNo));
    expect(queuedJob).toBeDefined();

    // 重新预热缓存（当前缓存值为 stock=8）
    const warmed = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(warmed.body.data.stock).toBe(8);
    expect(await rawRedis.exists(productKey)).toBe(1);

    // 等待真实 BullMQ Worker 延时到期（1.2s）自动取消订单
    await waitForCondition(
      () =>
        orders.find((o) => o.order_no === orderNo)?.order_status_code ===
        OrderStatus.CANCELLED,
      10_000,
    );

    const cancelledOrder = orders.find((o) => o.order_no === orderNo)!;
    expect(cancelledOrder.cancel_at).not.toBeNull();
    expect(products[0].stock).toBe(10);
    // 超时自动取消回补库存后，真实 Redis 中的旧商品缓存（stock=8）也已失效
    expect(await rawRedis.exists(productKey)).toBe(0);

    const freshProduct = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(freshProduct.body.data.stock).toBe(10);
  });

  it('真实 BullMQ 支付成功后立即撤回延时任务，等待超时后订单仍保持待发货且库存零误回补', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 100,
        items: [{ product_id: 1, product_count: 2 }],
      })
      .expect(201);
    const orderNo = createRes.body.data.order_no as string;
    expect(products[0].stock).toBe(8);

    // 立即支付
    await request(app.getHttpServer())
      .post(`/orders/${orderNo}/pay`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);

    const scheduler = app.get<BullMqOrderTimeoutScheduler>(
      ORDER_TIMEOUT_SCHEDULER,
    );
    const removedJob = await scheduler
      .getQueue()
      .getJob(buildOrderTimeoutJobId(orderNo));
    expect(removedJob).toBeUndefined();

    // 等待超过 1.2s 超时窗口后复查：订单仍为待发货且库存保持 8
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const paidOrder = orders.find((o) => o.order_no === orderNo)!;
    expect(paidOrder.order_status_code).toBe(OrderStatus.PENDING_SHIPMENT);
    expect(products[0].stock).toBe(8);
  });

  it('真实 Redis 手动取消订单回补库存自动失效商品缓存，且并发重复触发超时取消保持严格幂等', async () => {
    const productKey = `${keyPrefix}${buildProductDetailCacheKey(1)}`;
    const initialStock = products[0].stock;

    // 1. 下单 -> 预热缓存 -> 手动取消 -> 校验库存回补且真实 Redis 缓存已失效
    const manualOrderRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 100,
        items: [{ product_id: 1, product_count: 1 }],
      })
      .expect(201);
    const manualOrderNo = manualOrderRes.body.data.order_no as string;
    expect(products[0].stock).toBe(initialStock - 1);

    await request(app.getHttpServer()).get('/products/1').expect(200);
    expect(await rawRedis.exists(productKey)).toBe(1);

    await request(app.getHttpServer())
      .post(`/orders/${manualOrderNo}/cancel`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(products[0].stock).toBe(initialStock);
    expect(await rawRedis.exists(productKey)).toBe(0);

    // 2. 并发重复执行 cancelExpiredOrder：仅成功取消 1 次，严防双回补库存
    const raceOrderRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        address_id: 100,
        items: [{ product_id: 1, product_count: 2 }],
      })
      .expect(201);
    const raceOrderNo = raceOrderRes.body.data.order_no as string;
    expect(products[0].stock).toBe(initialStock - 2);

    // 模拟订单已过支付超时窗口（1.2s）后再并发触发，验证取消幂等只回补一次
    orders.find((o) => o.order_no === raceOrderNo)!.create_at = new Date(
      Date.now() - 60_000,
    );
    const orderService = app.get(OrderService);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        orderService.cancelExpiredOrder(raceOrderNo),
      ),
    );
    expect(results.filter((r) => r.cancelled)).toHaveLength(1);
    expect(products[0].stock).toBe(initialStock);
  });

  it('Redis 不可达/断连时自动降级，商品查询、下单、支付与优雅关闭均快速返回不阻塞', async () => {
    vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1/15');
    vi.stubEnv('CACHE_DRIVER', 'redis');
    vi.stubEnv('QUEUE_DRIVER', 'bullmq');

    const degradedProducts = [
      {
        id: 1,
        product_name: '降级测试商品',
        product_size: '标准',
        product_price: 50,
        stock: 5,
        product_detail: '详情',
        classfication_id: 5,
        create_at: new Date('2026-12-01T00:00:00Z'),
        update_at: null,
        is_del: false,
      },
    ];
    const degradedOrders: Array<{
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
    }> = [];
    const passwordHash = await bcrypt.hash('pass123456', 4);
    const degradedUser = {
      id: 10,
      account: 'degraded_buyer',
      password: passwordHash,
      nick_name: '降级买家',
      avatar: '/b.png',
      telephone: '13800008888',
      email: 'd@example.com',
      create_at: new Date('2026-12-01T00:00:00Z'),
      is_del: false,
    };
    const degradedAddress = {
      id: 100,
      user_id: 10,
      receiver_name: '张三',
      receiver_phone: '13800008888',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 1 号',
      is_del: false,
    };

    const degradedPrisma: Record<string, unknown> = {
      $transaction: async <T>(
        fn: (tx: Record<string, unknown>) => Promise<T>,
      ): Promise<T> => fn(degradedPrisma),
      $queryRaw: vi.fn(async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const vals = getSqlValues(sqlObj, rest);
        if (sql.includes('FROM user_info')) {
          const [userId] = vals as [number];
          return userId === degradedUser.id && !degradedUser.is_del
            ? [{ id: degradedUser.id }]
            : [];
        }
        if (sql.includes('FROM user_address')) return [{ id: 100 }];
        if (sql.includes('FROM product_info') && sql.includes('IN (')) {
          return [{ id: 1, product_price: '50.00' }];
        }
        if (sql.includes('FROM order_info')) {
          const [orderNo] = vals as [string];
          return degradedOrders
            .filter((o) => o.order_no === orderNo)
            .map((o) => ({
              id: o.id,
              order_no: o.order_no,
              user_id: o.user_id,
              order_status: o.order_status,
              order_status_code: o.order_status_code,
              stock_deducted: 1,
              create_at: o.create_at,
            }));
        }
        return [];
      }),
      $executeRaw: vi.fn(async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const vals = getSqlValues(sqlObj, rest);
        if (sql.includes('SET stock = stock -')) {
          const [qty] = vals as [number];
          degradedProducts[0].stock -= qty;
          return 1;
        }
        return 0;
      }),
      user_info: {
        findFirst: vi.fn(async () => degradedUser),
      },
      user_role_info: {
        findMany: vi.fn(async () => []),
      },
      product_info: {
        findFirst: vi.fn(async () => ({
          ...degradedProducts[0],
          product_price: '50.00',
          product_classfication: { id: 5, product_type: '外设', is_del: false },
          photo_info: [],
        })),
      },
      order_info: {
        create: vi.fn(async ({ data }: { data: { order_no: string } }) => {
          const row = {
            id: degradedOrders.length + 1,
            order_no: data.order_no,
            user_id: 10,
            address_id: 100,
            order_total_amount: '50.00',
            order_status: '0',
            order_status_code: 0,
            pay_at: null,
            ship_at: null,
            return_at: null,
            finish_at: null,
            cancel_at: null,
            stock_deducted: true,
            create_at: new Date(),
            update_at: null,
            is_del: false,
          };
          degradedOrders.push(row);
          return {
            ...row,
            user_address: degradedAddress,
            user_info: {
              id: 10,
              account: degradedUser.account,
              nick_name: degradedUser.nick_name,
            },
            order_detail_info: [
              {
                product_id: 1,
                product_count: 1,
                product_price: '50.00',
                product_info: {
                  id: 1,
                  product_name: degradedProducts[0].product_name,
                  product_size: degradedProducts[0].product_size,
                  is_del: false,
                },
              },
            ],
          };
        }),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: { order_status?: string; pay_at?: Date };
          }) => {
            const row = degradedOrders.find((o) => o.id === where.id)!;
            Object.assign(row, data);
            if (data.order_status !== undefined) {
              row.order_status_code = Number(data.order_status);
            }
            return row;
          },
        ),
        findFirst: vi.fn(async () => {
          const row = degradedOrders[0];
          return {
            ...row,
            user_address: degradedAddress,
            user_info: {
              id: 10,
              account: degradedUser.account,
              nick_name: degradedUser.nick_name,
            },
            order_detail_info: [
              {
                product_id: 1,
                product_count: 1,
                product_price: '50.00',
                product_info: {
                  id: 1,
                  product_name: degradedProducts[0].product_name,
                  product_size: degradedProducts[0].product_size,
                  is_del: false,
                },
              },
            ],
          };
        }),
      },
    };

    const degradedModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(degradedPrisma)
      .compile();

    const degradedApp =
      degradedModule.createNestApplication<NestExpressApplication>();
    configureApp(degradedApp);
    await degradedApp.init();

    const startedAt = Date.now();
    try {
      const loginRes = await request(degradedApp.getHttpServer())
        .post('/auth/login')
        .send({ account: 'degraded_buyer', password: 'pass123456' })
        .expect(200);
      const token = loginRes.body.data.accessToken as string;

      // Redis 不可达时商品详情自动降级回源 DB
      const productRes = await request(degradedApp.getHttpServer())
        .get('/products/1')
        .expect(200);
      expect(productRes.body.data.stock).toBe(5);

      // Redis 不可达时下单快速降级不阻塞、不回滚
      const orderRes = await request(degradedApp.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          address_id: 100,
          items: [{ product_id: 1, product_count: 1 }],
        })
        .expect(201);
      const orderNo = orderRes.body.data.order_no as string;

      // Redis 不可达时支付撤回任务快速降级不阻塞
      await request(degradedApp.getHttpServer())
        .post(`/orders/${orderNo}/pay`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    } finally {
      await degradedApp.close();
      vi.stubEnv('REDIS_URL', redisTestUrl);
    }

    // 整个断连降级流程 + 优雅关闭应在 5 秒内完成（无无限挂起）
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });
});
