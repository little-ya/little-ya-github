import 'dotenv/config';
import { BadRequestException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { MAX_USER_ADDRESSES } from '../src/address/address.constants.js';
import { AddressModule } from '../src/address/address.module.js';
import { AddressService } from '../src/address/services/address.service.js';
import { CacheModule } from '../src/cache/cache.module.js';
import { OrderModule } from '../src/order/order.module.js';
import { OrderService } from '../src/order/services/order.service.js';
import { parseLocalDatabaseUrl } from '../src/prisma/database-url.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { QueueModule } from '../src/queue/queue.module.js';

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
 * 真实 MySQL InnoDB 收货地址并发集成测试：
 * 1. 默认/选中标记并发互斥 + 触发器 deleted_at / update_at 校验
 * 2. 单用户 50 条地址上限并发防突破
 * 3. POST /orders（OrderService.create）与地址写操作并发零死锁（验证 user_info -> user_address 单向锁序 DAG）
 */
describe('Address Concurrency & Order Lock-Order Integration (Real MySQL InnoDB)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let addressService: AddressService;
  let orderService: OrderService;

  let testClassificationId: number;
  const createdUserIds: number[] = [];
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
        AddressModule,
        OrderModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    addressService = moduleRef.get(AddressService);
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
  });

  afterAll(async () => {
    try {
      if (prisma) {
        if (createdOrderNos.length > 0) {
          const orders = await prisma.order_info.findMany({
            where: { order_no: { in: createdOrderNos } },
            select: { id: true },
          });
          const orderIds = orders.map((o) => o.id);
          if (orderIds.length > 0) {
            await prisma.order_detail_info.deleteMany({
              where: { order_id: { in: orderIds } },
            });
            await prisma.order_info.deleteMany({
              where: { id: { in: orderIds } },
            });
          }
        }
        if (createdUserIds.length > 0) {
          await prisma.user_address.deleteMany({
            where: { user_id: { in: createdUserIds } },
          });
          await prisma.user_info.deleteMany({
            where: { id: { in: createdUserIds } },
          });
        }
        if (createdProductIds.length > 0) {
          await prisma.product_info.deleteMany({
            where: { id: { in: createdProductIds } },
          });
        }
      }
    } finally {
      await moduleRef?.close();
    }
  });

  async function createIsolatedUser(tag: string): Promise<number> {
    const suffix = `${tag}_${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const user = await prisma.user_info.create({
      data: {
        account: `addr_conc_${suffix}`,
        password: 'unused',
        nick_name: `地址并发测试_${tag}`,
        avatar: '/uploads/test-avatar.png',
        telephone: '13800008888',
        email: `addr_${suffix}@test.local`,
        create_at: new Date(),
        is_del: false,
      },
      select: { id: true },
    });
    createdUserIds.push(user.id);
    return user.id;
  }

  async function createTestProduct(stock: number): Promise<number> {
    const product = await prisma.product_info.create({
      data: {
        product_name: `地址锁序测试商品_${Date.now()}`,
        product_size: '标准装',
        product_price: '25.00',
        stock,
        product_detail: '锁序并发测试专用',
        classfication_id: testClassificationId,
        create_at: new Date(),
        is_del: false,
      },
      select: { id: true },
    });
    createdProductIds.push(product.id);
    return product.id;
  }

  it('并发新增与切换默认/选中地址保持唯一不变量，且软删触发器写入 deleted_at', async () => {
    const userId = await createIsolatedUser('flags');

    // 15 并发创建同时声明默认和选中
    const created = await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        addressService.create(userId, {
          receiver_name: `收货人_${idx}`,
          receiver_phone: `1380000${String(1000 + idx)}`,
          province: '广东省',
          city: '深圳市',
          area: '南山区',
          address_detail: `科技园 ${idx} 号`,
          is_default_address: true,
          is_checked: true,
        }),
      ),
    );
    expect(created).toHaveLength(15);

    const activeAfterCreate = await prisma.user_address.findMany({
      where: { user_id: userId, is_del: false },
    });
    expect(activeAfterCreate).toHaveLength(15);
    expect(
      activeAfterCreate.filter((row) => row.is_default_address),
    ).toHaveLength(1);
    expect(activeAfterCreate.filter((row) => row.is_checked)).toHaveLength(1);

    // 15 并发交错切换默认与选中地址
    await Promise.all(
      created.flatMap((addr, idx) => [
        addressService.setDefault(userId, addr.id),
        addressService.setChecked(
          userId,
          created[(idx + 3) % created.length].id,
        ),
      ]),
    );

    const activeAfterToggle = await prisma.user_address.findMany({
      where: { user_id: userId, is_del: false },
    });
    expect(
      activeAfterToggle.filter((row) => row.is_default_address),
    ).toHaveLength(1);
    expect(activeAfterToggle.filter((row) => row.is_checked)).toHaveLength(1);

    // 修改后验证 ON UPDATE CURRENT_TIMESTAMP 自动填充 update_at，软删后验证触发器自动填充 deleted_at 与 deleted_by
    const targetId = created[0].id;
    await addressService.update(userId, targetId, {
      receiver_name: '更新后的收货人',
    });
    const updatedRow = await prisma.user_address.findUnique({
      where: { id: targetId },
    });
    expect(updatedRow?.update_at).toBeInstanceOf(Date);

    await addressService.remove(userId, targetId);
    const deletedRow = await prisma.user_address.findUnique({
      where: { id: targetId },
    });
    expect(deletedRow?.is_del).toBe(true);
    expect(deletedRow?.deleted_at).toBeInstanceOf(Date);
    expect(deletedRow?.deleted_by).toBe(userId);
  });

  it('并发创建严格守住单用户 50 条收货地址上限', async () => {
    const userId = await createIsolatedUser('cap');
    const prefilled = MAX_USER_ADDRESSES - 5;
    const now = new Date();

    await prisma.user_address.createMany({
      data: Array.from({ length: prefilled }, (_, idx) => ({
        user_id: userId,
        receiver_name: `预置_${idx}`,
        receiver_phone: '13800138000',
        is_default_address: false,
        is_checked: false,
        province: '上海市',
        city: '上海市',
        area: '浦东新区',
        address_detail: `张江路 ${idx} 号`,
        create_at: now,
        is_del: false,
        created_by: userId,
      })),
    });

    const settled = await Promise.allSettled(
      Array.from({ length: 15 }, (_, idx) =>
        addressService.create(userId, {
          receiver_name: `并发_${idx}`,
          receiver_phone: '13800138000',
          province: '上海市',
          city: '上海市',
          area: '浦东新区',
          address_detail: `并发路 ${idx} 号`,
        }),
      ),
    );

    const succeeded = settled.filter((r) => r.status === 'fulfilled');
    const badRequests = settled.filter(
      (r) => r.status === 'rejected' && r.reason instanceof BadRequestException,
    );
    const unexpected = settled.filter(
      (r) =>
        r.status === 'rejected' && !(r.reason instanceof BadRequestException),
    );

    expect(unexpected).toEqual([]);
    expect(succeeded).toHaveLength(5);
    expect(badRequests).toHaveLength(10);

    const finalCount = await prisma.user_address.count({
      where: { user_id: userId, is_del: false },
    });
    expect(finalCount).toBe(MAX_USER_ADDRESSES);
  });

  it('同一用户并发直接下单（POST /orders）与地址修改/设默认/软删除零 InnoDB 死锁', async () => {
    const userId = await createIsolatedUser('order_lock');
    const productId = await createTestProduct(100);

    const addrA = await addressService.create(userId, {
      receiver_name: '主地址',
      receiver_phone: '13800138001',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 A 栋',
      is_default_address: true,
      is_checked: true,
    });
    const addrB = await addressService.create(userId, {
      receiver_name: '备用地址',
      receiver_phone: '13800138002',
      province: '广东省',
      city: '深圳市',
      area: '福田区',
      address_detail: '中心区 B 栋',
    });

    // 1. 12 笔直接下单 + 12 笔地址更新/切换默认/切换选中并发交错，全部必须成功且 0 死锁
    const mixedTasks = Array.from({ length: 12 }, (_, idx) => [
      orderService
        .create(
          {
            address_id: addrA.id,
            items: [{ product_id: productId, product_count: 1 }],
          },
          userId,
        )
        .then((order) => {
          createdOrderNos.push(order.order_no);
          return order;
        }),
      idx % 4 === 0
        ? addressService.update(userId, addrA.id, {
            receiver_name: `主地址_${idx}`,
          })
        : idx % 4 === 1
          ? addressService.setDefault(userId, addrB.id)
          : idx % 4 === 2
            ? addressService.setChecked(userId, addrB.id)
            : addressService.setDefault(userId, addrA.id),
    ]).flat();

    const mixedResults = await Promise.allSettled(mixedTasks);
    const mixedRejections = mixedResults.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    expect(mixedRejections).toEqual([]);

    // 2. 并发直接下单与软删除同一地址：软删必须成功，下单只允许成功或因地址已软删报 400，严禁死锁 (1213)
    const [removeResult, ...orderResults] = await Promise.allSettled([
      addressService.remove(userId, addrB.id),
      ...Array.from({ length: 8 }, () =>
        orderService
          .create(
            {
              address_id: addrB.id,
              items: [{ product_id: productId, product_count: 1 }],
            },
            userId,
          )
          .then((order) => {
            createdOrderNos.push(order.order_no);
            return order;
          }),
      ),
    ]);

    expect(removeResult.status).toBe('fulfilled');
    if (removeResult.status === 'fulfilled') {
      expect(removeResult.value).toEqual({ id: addrB.id, deleted: true });
    }

    const unexpectedOrderErrors = orderResults.filter((r) => {
      if (r.status !== 'rejected') {
        return false;
      }
      return !(
        r.reason instanceof BadRequestException &&
        r.reason.message.includes('收货地址不存在或无权使用')
      );
    });
    expect(unexpectedOrderErrors).toEqual([]);
  });
});
