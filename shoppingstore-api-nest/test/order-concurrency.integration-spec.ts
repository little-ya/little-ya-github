import 'dotenv/config';
import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus } from '../src/order/domain/order-status.enum.js';
import { OrderModule } from '../src/order/order.module.js';
import { OrderService } from '../src/order/services/order.service.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

/**
 * 真实 MySQL 并发防超卖 / 防死锁 / 防双回补集成测试。
 * 依赖本机已应用 Phase 6 迁移的 MySQL 与 .env 中的 DATABASE_URL。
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
    if (!process.env.DATABASE_URL) {
      throw new Error(
        'DATABASE_URL 未配置：请确认 shoppingstore-api-nest/.env 已就绪后再执行 pnpm test:concurrency',
      );
    }

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        OrderModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    orderService = moduleRef.get(OrderService);

    const activeUser = await prisma.user_info.findFirst({
      where: { is_del: false },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    const activeClassification = await prisma.product_classfication.findFirst({
      where: { is_del: false },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (!activeUser || !activeClassification) {
      throw new Error('缺少可用的测试用户或商品分类，无法执行并发集成测试');
    }

    testUserId = activeUser.id;
    testClassificationId = activeClassification.id;

    const now = new Date();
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
        address_detail: `并发测试地址-${Date.now()}`,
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
      const orderWhereOr = [
        ...(createdOrderNos.length > 0
          ? [{ order_no: { in: createdOrderNos } }]
          : []),
        ...(testAddressId ? [{ address_id: testAddressId }] : []),
      ];
      let orderIds: number[] = [];
      if (orderWhereOr.length > 0) {
        const createdOrders = await prisma.order_info.findMany({
          where: { OR: orderWhereOr },
          select: { id: true },
        });
        orderIds = createdOrders.map((o) => o.id);
      }

      const detailWhereOr = [
        ...(orderIds.length > 0 ? [{ order_id: { in: orderIds } }] : []),
        ...(createdProductIds.length > 0
          ? [{ product_id: { in: createdProductIds } }]
          : []),
      ];
      if (detailWhereOr.length > 0) {
        await prisma.order_detail_info.deleteMany({
          where: { OR: detailWhereOr },
        });
      }
      if (orderIds.length > 0) {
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
        cancel_at: true,
      },
    });
    expect(dbOrder.order_status).toBe('5');
    expect(dbOrder.order_status_code).toBe(OrderStatus.CANCELLED);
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
});
