import 'dotenv/config';
import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { generateOrderNo } from '../src/order/domain/order-no.util.js';
import { OrderStatus } from '../src/order/domain/order-status.enum.js';
import { OrderModule } from '../src/order/order.module.js';
import { OrderService } from '../src/order/services/order.service.js';
import { parseLocalDatabaseUrl } from '../src/prisma/database-url.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

function resolveIsolatedTestDatabaseUrl(): string {
  const testDbUrl = process.env.CONCURRENCY_TEST_DATABASE_URL?.trim();
  if (!testDbUrl) {
    throw new Error(
      'CONCURRENCY_TEST_DATABASE_URL 未配置：为防止并发测试误触应用库，必须在 .env 中配置独立隔离测试库（如 mysql://nest_app:...@127.0.0.1:3306/shopping_store_test）',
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
 * 真实 MySQL 并发防超卖 / 防死锁 / 防双回补 / 历史订单不误回补集成测试。
 * 强制运行在 CONCURRENCY_TEST_DATABASE_URL 指定的独立测试库上，严禁连接应用库 shopping_store。
 * 执行命令：pnpm test:concurrency
 */
describe('Order Concurrency Integration (Real MySQL InnoDB)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let orderService: OrderService;

  let testUserId: number;
  let testClassificationId: number;
  let testAddressId: number;
  const createdProductIds: number[] = [];
  const createdOrderNos: string[] = [];

  beforeAll(async () => {
    const testDbUrl = resolveIsolatedTestDatabaseUrl();

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ DATABASE_URL: testDbUrl })],
        }),
        PrismaModule,
        OrderModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    orderService = moduleRef.get(OrderService);

    const activeClassification = await prisma.product_classfication.findFirst({
      where: { is_del: false },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (!activeClassification) {
      throw new Error('独立测试库缺少可用商品分类，无法执行并发集成测试');
    }
    testClassificationId = activeClassification.id;

    const now = new Date();
    const runTag = `${Date.now()}_${Math.floor(Math.random() * 10_000)}`;

    // 为本轮测试创建专属隔离用户与收货地址，确保清理范围严格限定为本轮创建的订单
    const testUser = await prisma.user_info.create({
      data: {
        account: `concurrency_test_${runTag}`,
        password: 'not-a-login-password-hash',
        nick_name: '并发测试专用账号',
        avatar: '/uploads/test-avatar.png',
        telephone: '13800009999',
        email: `concurrency_${runTag}@test.local`,
        create_at: now,
        is_del: false,
      },
      select: { id: true },
    });
    testUserId = testUser.id;

    const address = await prisma.user_address.create({
      data: {
        receiver_name: '并发测试收货人',
        receiver_phone: '13800009999',
        is_default_address: false,
        is_checked: false,
        user_id: testUserId,
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: `并发测试地址-${runTag}`,
        create_at: now,
        is_del: false,
        created_by: testUserId,
      },
      select: { id: true },
    });
    testAddressId = address.id;
  });

  afterAll(async () => {
    if (!prisma) {
      await moduleRef?.close();
      return;
    }

    try {
      // 严格仅清理本轮测试确认创建的订单（通过记录的 order_no 或本轮专属 testUserId+testAddressId），
      // 绝不按 product_id 跨订单删除明细
      const orderWhereOr = [
        ...(createdOrderNos.length > 0
          ? [{ order_no: { in: createdOrderNos } }]
          : []),
        ...(testUserId && testAddressId
          ? [{ user_id: testUserId, address_id: testAddressId }]
          : []),
      ];
      let orderIds: number[] = [];
      if (orderWhereOr.length > 0) {
        const ownedOrders = await prisma.order_info.findMany({
          where: { OR: orderWhereOr },
          select: { id: true },
        });
        orderIds = ownedOrders.map((o) => o.id);
      }

      if (orderIds.length > 0) {
        await prisma.order_detail_info.deleteMany({
          where: { order_id: { in: orderIds } },
        });
        await prisma.order_info.deleteMany({
          where: { id: { in: orderIds } },
        });
      }

      if (createdProductIds.length > 0) {
        await prisma.product_info.deleteMany({
          where: { id: { in: createdProductIds } },
        });
      }

      if (testAddressId) {
        await prisma.user_address.deleteMany({
          where: { id: testAddressId },
        });
      }

      if (testUserId) {
        await prisma.user_info.deleteMany({
          where: { id: testUserId },
        });
      }
    } finally {
      await moduleRef.close();
    }
  });

  async function createTestProduct(name: string, stock: number, price: string) {
    const product = await prisma.product_info.create({
      data: {
        product_name: `[CONCURRENCY_TEST] ${name} ${Date.now()}`,
        product_size: '测试规格',
        product_price: price,
        stock,
        product_detail: '并发防超卖集成测试专用商品，测试结束后自动清理',
        classfication_id: testClassificationId,
        create_at: new Date(),
        is_del: false,
        created_by: testUserId,
      },
      select: { id: true, stock: true },
    });
    createdProductIds.push(product.id);
    return product;
  }

  it('prevents overselling under 50 concurrent orders for 10 units of stock', async () => {
    const product = await createTestProduct('单品抢购', 10, '99.90');
    const startedAt = Date.now();

    const settled = await Promise.allSettled(
      Array.from({ length: 50 }, () =>
        orderService.create(
          {
            address_id: testAddressId,
            items: [{ product_id: product.id, product_count: 1 }],
          },
          testUserId,
        ),
      ),
    );
    const durationMs = Date.now() - startedAt;

    const succeeded = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');

    for (const item of succeeded) {
      createdOrderNos.push(item.value.order_no);
    }

    const conflictErrors = rejected.filter(
      (r) => r.reason instanceof ConflictException,
    );
    const unexpectedErrors = rejected.filter(
      (r) => !(r.reason instanceof ConflictException),
    );

    expect(unexpectedErrors).toEqual([]);
    expect(succeeded).toHaveLength(10);
    expect(conflictErrors).toHaveLength(40);

    const uniqueOrderNos = new Set(succeeded.map((r) => r.value.order_no));
    expect(uniqueOrderNos.size).toBe(10);

    const dbProduct = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(dbProduct.stock).toBe(0);

    const dbDetails = await prisma.order_detail_info.findMany({
      where: { product_id: product.id },
      select: { product_count: true },
    });
    const totalSold = dbDetails.reduce((sum, d) => sum + d.product_count, 0);
    expect(totalSold).toBe(10);

    console.info(
      `[concurrency] 50x单品抢购(stock=10): succeeded=10, conflict=40, finalStock=0, duration=${durationMs}ms`,
    );
  });

  it('avoids deadlocks when 20 concurrent multi-item orders request [A,B] and [B,A] in opposite orders', async () => {
    const productA = await createTestProduct('交叉商品A', 5, '25.00');
    const productB = await createTestProduct('交叉商品B', 5, '35.50');
    const startedAt = Date.now();

    const settled = await Promise.allSettled(
      Array.from({ length: 20 }, (_, idx) => {
        const items =
          idx % 2 === 0
            ? [
                { product_id: productA.id, product_count: 1 },
                { product_id: productB.id, product_count: 1 },
              ]
            : [
                { product_id: productB.id, product_count: 1 },
                { product_id: productA.id, product_count: 1 },
              ];
        return orderService.create(
          { address_id: testAddressId, items },
          testUserId,
        );
      }),
    );
    const durationMs = Date.now() - startedAt;

    const succeeded = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');

    for (const item of succeeded) {
      createdOrderNos.push(item.value.order_no);
    }

    const unexpectedErrors = rejected.filter(
      (r) => !(r.reason instanceof ConflictException),
    );
    expect(unexpectedErrors).toEqual([]);
    expect(succeeded).toHaveLength(5);
    expect(rejected).toHaveLength(15);

    const [finalA, finalB] = await Promise.all([
      prisma.product_info.findUniqueOrThrow({
        where: { id: productA.id },
        select: { stock: true },
      }),
      prisma.product_info.findUniqueOrThrow({
        where: { id: productB.id },
        select: { stock: true },
      }),
    ]);
    expect(finalA.stock).toBe(0);
    expect(finalB.stock).toBe(0);

    console.info(
      `[concurrency] 20x交叉下单([A,B] vs [B,A], stock=5): succeeded=5, conflict=15, deadlocks=0, duration=${durationMs}ms`,
    );
  });

  it('restores stock exactly once under 10 concurrent cancel requests on the same order', async () => {
    const product = await createTestProduct('并发取消回补', 10, '49.90');
    const created = await orderService.create(
      {
        address_id: testAddressId,
        items: [{ product_id: product.id, product_count: 3 }],
      },
      testUserId,
    );
    createdOrderNos.push(created.order_no);

    const afterCreate = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(afterCreate.stock).toBe(7);

    const startedAt = Date.now();
    const settled = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        orderService.cancelByUser(testUserId, created.order_no),
      ),
    );
    const durationMs = Date.now() - startedAt;

    const succeeded = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');
    const unexpectedErrors = rejected.filter(
      (r) => !(r.reason instanceof ConflictException),
    );

    expect(unexpectedErrors).toEqual([]);
    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    const dbOrder = await prisma.order_info.findUniqueOrThrow({
      where: { order_no: created.order_no },
      select: {
        order_status: true,
        order_status_code: true,
        stock_deducted: true,
        cancel_at: true,
      },
    });
    expect(dbOrder.order_status).toBe('5');
    expect(dbOrder.order_status_code).toBe(OrderStatus.CANCELLED);
    expect(dbOrder.stock_deducted).toBe(true);
    expect(dbOrder.cancel_at).not.toBeNull();

    const afterCancel = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(afterCancel.stock).toBe(10);

    console.info(
      `[concurrency] 10x并发取消同单(qty=3): succeeded=1, conflict=9, finalStock=10, duration=${durationMs}ms`,
    );
  });

  it('does not inflate stock when cancelling a legacy pre-Phase-6 order (stock_deducted=false) alongside new orders', async () => {
    const product = await createTestProduct('新旧订单混合', 100, '88.00');
    const legacyOrderNo = `SOLEGACY${Date.now()}`;
    const now = new Date();

    // 模拟历史未扣库存订单（stock_deducted = false，未动用 product.stock = 100）
    await prisma.order_info.create({
      data: {
        order_no: legacyOrderNo,
        user_id: testUserId,
        address_id: testAddressId,
        order_total_amount: '176.00',
        order_status: '1',
        stock_deducted: false,
        create_at: now,
        is_del: false,
        order_detail_info: {
          create: [
            {
              product_id: product.id,
              product_count: 2,
              product_price: '88.00',
              create_at: now,
              is_del: false,
            },
          ],
        },
      },
    });
    createdOrderNos.push(legacyOrderNo);

    // 同商品再下一笔新订单（扣减 3 件 -> stock=97, stock_deducted=true）
    const newOrder = await orderService.create(
      {
        address_id: testAddressId,
        items: [{ product_id: product.id, product_count: 3 }],
      },
      testUserId,
    );
    createdOrderNos.push(newOrder.order_no);

    const midProduct = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(midProduct.stock).toBe(97);

    // 取消历史订单：库存保持 97（不得变成 99）
    const legacyCancelled = await orderService.cancelByUser(
      testUserId,
      legacyOrderNo,
    );
    expect(legacyCancelled.order_status).toBe(OrderStatus.CANCELLED);

    const afterLegacyCancel = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(afterLegacyCancel.stock).toBe(97);

    // 取消新订单：库存精确回补 3 件回到 100
    const newCancelled = await orderService.cancelByUser(
      testUserId,
      newOrder.order_no,
    );
    expect(newCancelled.order_status).toBe(OrderStatus.CANCELLED);

    const afterNewCancel = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(afterNewCancel.stock).toBe(100);
  });

  it('backfills early Phase 6 (50c95d1) orders via patch predicate on real MySQL 8 and restores stock on cancel', async () => {
    const product = await createTestProduct('跨版本补丁回填', 100, '66.00');
    const earlyOrderNo = generateOrderNo();
    const createdAt = new Date('2026-12-22T08:00:00Z');

    // 模拟 50c95d1 已扣减 3 件库存（100 -> 97）但刚加列时 stock_deducted 默认 0 的中间状态
    await prisma.$executeRaw`
      UPDATE product_info
      SET stock = stock - 3
      WHERE id = ${product.id} AND stock >= 3
    `;
    await prisma.order_info.create({
      data: {
        order_no: earlyOrderNo,
        user_id: testUserId,
        address_id: testAddressId,
        order_total_amount: '198.00',
        order_status: '0',
        stock_deducted: false,
        create_at: createdAt,
        is_del: false,
        created_by: testUserId,
        order_detail_info: {
          create: [
            {
              product_id: product.id,
              product_count: 3,
              product_price: '66.00',
              create_at: createdAt,
              is_del: false,
              created_by: testUserId,
            },
          ],
        },
      },
    });
    createdOrderNos.push(earlyOrderNo);

    // 在真实 MySQL 8 上执行与 phase6-order-stock-patch.sql 一致的精确回填语句
    const updatedRows = await prisma.$executeRaw`
      UPDATE order_info
      SET stock_deducted = 1, update_at = update_at
      WHERE order_no = ${earlyOrderNo}
        AND created_by IS NOT NULL
        AND created_by = user_id
        AND REGEXP_LIKE(order_no, '^SO[0-9a-f]{32}$', 'c')
    `;
    expect(updatedRows).toBe(1);

    const patchedOrder = await prisma.order_info.findUniqueOrThrow({
      where: { order_no: earlyOrderNo },
      select: { stock_deducted: true, update_at: true },
    });
    expect(patchedOrder.stock_deducted).toBe(true);
    expect(patchedOrder.update_at).toBeNull();

    // 升级后取消该早期 Phase 6 订单：库存必须从 97 精确回补至 100
    const cancelled = await orderService.cancelByUser(testUserId, earlyOrderNo);
    expect(cancelled.order_status).toBe(OrderStatus.CANCELLED);

    const finalProduct = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(finalProduct.stock).toBe(100);
  });
});
