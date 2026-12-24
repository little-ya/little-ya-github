import 'dotenv/config';
import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CacheModule } from '../src/cache/cache.module.js';
import { CartModule } from '../src/cart/cart.module.js';
import { CartService } from '../src/cart/services/cart.service.js';
import { generateOrderNo } from '../src/order/domain/order-no.util.js';
import { OrderStatus } from '../src/order/domain/order-status.enum.js';
import { OrderModule } from '../src/order/order.module.js';
import { OrderRepository } from '../src/order/repositories/order.repository.js';
import { OrderService } from '../src/order/services/order.service.js';
import { parseLocalDatabaseUrl } from '../src/prisma/database-url.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { QueueModule } from '../src/queue/queue.module.js';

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
  let cartService: CartService;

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
          load: [
            () => ({
              DATABASE_URL: testDbUrl,
              REDIS_URL: '',
              CACHE_DRIVER: 'noop',
              QUEUE_DRIVER: 'noop',
            }),
          ],
        }),
        CacheModule,
        QueueModule,
        PrismaModule,
        CartModule,
        OrderModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    orderService = moduleRef.get(OrderService);
    cartService = moduleRef.get(CartService);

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

      if (testUserId) {
        await prisma.shopping_car.deleteMany({
          where: { user_id: testUserId },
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

  it('avoids InnoDB deadlocks under concurrent empty-cart addItem and concurrent addItem + createFromCart', async () => {
    const product = await createTestProduct('购物车并发测试商品', 20, '30.00');

    // 1. 空购物车 5 并发首次加购（ReadCommitted 消除 Gap Lock + Insert Intention Lock 死锁）
    const addResults = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        cartService.addItem(testUserId, { product_id: product.id, count: 1 }),
      ),
    );
    const addFailures = addResults.filter((r) => r.status === 'rejected');
    expect(addFailures).toHaveLength(0);

    const cartBeforeCheckout = await cartService.getCart(testUserId);
    const productLines = cartBeforeCheckout.items.filter(
      (item) => item.product_id === product.id,
    );
    expect(productLines).toHaveLength(1);
    expect(productLines[0].count).toBe(5);

    // 2. 并发加购与购物车结算（统一锁序 user_info -> shopping_car -> user_address -> product_info，零 AB-BA 死锁）
    const mixedResults = await Promise.allSettled([
      orderService.createFromCart({ address_id: testAddressId }, testUserId),
      cartService.addItem(testUserId, { product_id: product.id, count: 2 }),
      cartService.addItem(testUserId, { product_id: product.id, count: 1 }),
    ]);

    const deadlocks = mixedResults.filter((r) => {
      if (r.status !== 'rejected') return false;
      const msg =
        r.reason instanceof Error ? r.reason.message : String(r.reason);
      return (
        msg.includes('1213') ||
        msg.includes('DEADLOCK') ||
        msg.includes('P2034')
      );
    });
    expect(deadlocks).toHaveLength(0);

    const checkoutResult = mixedResults[0];
    expect(checkoutResult.status).toBe('fulfilled');
    if (checkoutResult.status === 'fulfilled') {
      createdOrderNos.push(checkoutResult.value.order_no);
      const boughtQty = checkoutResult.value.items.reduce(
        (sum, line) => sum + line.product_count,
        0,
      );
      const dbProduct = await prisma.product_info.findUniqueOrThrow({
        where: { id: product.id },
        select: { stock: true },
      });
      expect(dbProduct.stock).toBe(20 - boughtQty);
    }
  });

  it('skips soft-deleted selected cart items in default checkout so summary and settlement stay consistent', async () => {
    await prisma.shopping_car.deleteMany({ where: { user_id: testUserId } });
    const validProduct = await createTestProduct('购物车有效商品', 10, '20.00');
    const deletedProduct = await createTestProduct(
      '购物车下架商品',
      10,
      '15.00',
    );

    await Promise.all(
      Array.from({ length: 3 }, () =>
        cartService.addItem(testUserId, {
          product_id: validProduct.id,
          count: 1,
        }),
      ),
    );
    await cartService.addItem(testUserId, {
      product_id: deletedProduct.id,
      count: 1,
    });
    await prisma.product_info.update({
      where: { id: deletedProduct.id },
      data: { is_del: true },
    });

    const summaryBeforeCheckout = await cartService.getCart(testUserId);
    expect(summaryBeforeCheckout.selected_count).toBe(3);

    const created = await orderService.createFromCart(
      { address_id: testAddressId },
      testUserId,
    );
    createdOrderNos.push(created.order_no);

    expect(created.items).toHaveLength(1);
    expect(created.items[0]).toMatchObject({
      product_id: validProduct.id,
      product_count: 3,
    });
    const validAfter = await prisma.product_info.findUniqueOrThrow({
      where: { id: validProduct.id },
      select: { stock: true },
    });
    expect(validAfter.stock).toBe(7);

    // 已下架商品未被结算，其购物车项仍保留，待用户手动移除
    const remainingDeletedRow = await prisma.shopping_car.findFirst({
      where: {
        user_id: testUserId,
        product_id: deletedProduct.id,
        is_del: false,
      },
    });
    expect(remainingDeletedRow).not.toBeNull();
  });

  it('rejects early timeout cancellation before create_at cutoff and reconciles expired pending orders on real MySQL', async () => {
    const product = await createTestProduct('超时补偿验证商品', 10, '15.00');
    const created = await orderService.create(
      {
        address_id: testAddressId,
        items: [{ product_id: product.id, product_count: 2 }],
      },
      testUserId,
    );
    createdOrderNos.push(created.order_no);

    // 未到支付超时窗口的订单不得被提前取消或回补库存
    const earlyCancel = await orderService.cancelExpiredOrder(created.order_no);
    expect(earlyCancel).toEqual({ cancelled: false, restoredProductIds: [] });
    const stockAfterEarlyCancel = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(stockAfterEarlyCancel.stock).toBe(8);

    // 回拨 create_at 超过默认 30 分钟超时窗口，补偿扫描应幂等取消并回补库存
    await prisma.order_info.update({
      where: { order_no: created.order_no },
      data: { create_at: new Date(Date.now() - 31 * 60 * 1000) },
    });
    // 仅向补偿流程提供本轮创建的订单，避免取消测试库里其他用户的订单。
    const scan = vi
      .spyOn(moduleRef.get(OrderRepository), 'findExpiredPendingOrders')
      .mockImplementation((cutoff, limit, afterId) =>
        prisma.order_info.findMany({
          where: {
            order_no: created.order_no,
            user_id: testUserId,
            id: { gt: afterId ?? 0 },
            create_at: { lte: cutoff },
            order_status_code: OrderStatus.PENDING_PAYMENT,
            is_del: false,
          },
          select: { id: true, order_no: true },
          take: limit,
        }),
      );
    try {
      expect(await orderService.reconcileExpiredOrders()).toEqual({
        scanned: 1,
        cancelled: 1,
        failed: 0,
      });
    } finally {
      scan.mockRestore();
    }

    const cancelledOrder = await prisma.order_info.findUniqueOrThrow({
      where: { order_no: created.order_no },
      select: { order_status_code: true, cancel_at: true },
    });
    expect(cancelledOrder.order_status_code).toBe(OrderStatus.CANCELLED);
    expect(cancelledOrder.cancel_at).not.toBeNull();
    const stockAfterReconcile = await prisma.product_info.findUniqueOrThrow({
      where: { id: product.id },
      select: { stock: true },
    });
    expect(stockAfterReconcile.stock).toBe(10);
  });

  it('limits concurrent first adds to available stock', async () => {
    const product = await createTestProduct('仅剩一件', 1, '10.00');
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        cartService.addItem(testUserId, { product_id: product.id, count: 1 }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toBeInstanceOf(ConflictException);
      }
    }
    const cart = await cartService.getCart(testUserId);
    expect(
      cart.items.find((item) => item.product_id === product.id)?.count,
    ).toBe(1);
  });

  it.each(['default', 'explicit', 'update'])(
    'keeps merged cart selection and quantity for %s',
    async (mode) => {
      await prisma.shopping_car.deleteMany({ where: { user_id: testUserId } });
      const product = await createTestProduct('重复勾选', 10, '10.00');
      const base = {
        user_id: testUserId,
        product_id: product.id,
        create_at: new Date(),
        is_del: false,
        created_by: testUserId,
      };
      await prisma.shopping_car.create({
        data: { ...base, count: 2, selected: 0 },
      });
      await prisma.shopping_car.create({
        data: { ...base, count: 3, selected: 1 },
      });
      const cart = await cartService.getCart(testUserId);
      expect(cart.selected_count).toBe(5);
      const id = cart.items[0].id;
      if (mode === 'update') {
        const updated = await cartService.updateItem(testUserId, id, {
          count: 4,
        });
        expect(updated.selected).toBe(true);
        return;
      }
      const order = await orderService.createFromCart(
        {
          address_id: testAddressId,
          ...(mode === 'explicit' ? { cart_item_ids: [id] } : {}),
        },
        testUserId,
      );
      createdOrderNos.push(order.order_no);
      expect(order.items).toMatchObject([
        { product_id: product.id, product_count: 5 },
      ]);
      expect((await cartService.getCart(testUserId)).items).toHaveLength(0);
    },
  );

  it('merges legacy duplicate active cart rows consistently on read, update and remove', async () => {
    await prisma.shopping_car.deleteMany({ where: { user_id: testUserId } });
    const product = await createTestProduct(
      '购物车重复行归并商品',
      10,
      '19.99',
    );
    const now = new Date();
    const baseRow = {
      user_id: testUserId,
      product_id: product.id,
      create_at: now,
      is_del: false,
      created_by: testUserId,
    };
    await prisma.shopping_car.create({
      data: { ...baseRow, count: 2, selected: 1 },
    });
    await prisma.shopping_car.create({
      data: { ...baseRow, count: 3, selected: 0 },
    });

    const merged = await cartService.getCart(testUserId);
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0]).toMatchObject({
      product_id: product.id,
      count: 5,
      selected: true,
      subtotal: 99.95,
    });
    expect(merged.total_count).toBe(5);
    expect(merged.selected_count).toBe(5);

    const updated = await cartService.updateItem(
      testUserId,
      merged.items[0].id,
      { count: 4 },
    );
    expect(updated.count).toBe(4);
    const afterUpdate = await cartService.getCart(testUserId);
    expect(afterUpdate.items).toHaveLength(1);
    expect(afterUpdate.items[0]).toMatchObject({
      product_id: product.id,
      count: 4,
    });

    await cartService.removeItem(testUserId, updated.id);
    const afterRemove = await cartService.getCart(testUserId);
    expect(afterRemove.items).toHaveLength(0);
  });
});
