import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { OrderStatus } from '../domain/order-status.enum.js';
import {
  isOrderNoUniqueViolation,
  OrderRepository,
  type OrderRecord,
} from './order.repository.js';

function makeOrderRecord(overrides?: Partial<OrderRecord>): OrderRecord {
  return {
    id: 100,
    order_no: 'SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c',
    user_id: 2,
    address_id: 3,
    order_total_amount: '356.00',
    order_status: '0',
    order_status_code: 0,
    pay_at: null,
    ship_at: null,
    return_at: null,
    finish_at: null,
    cancel_at: null,
    stock_deducted: true,
    create_at: new Date('2026-12-21T07:00:00Z'),
    update_at: null,
    user_address: {
      id: 3,
      user_id: 2,
      receiver_name: '张三',
      receiver_phone: '13800138000',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园路 1 号',
      is_del: false,
    },
    user_info: {
      id: 2,
      account: 'buyer01',
      nick_name: '张三',
    },
    order_detail_info: [
      {
        product_id: 1,
        product_count: 2,
        product_price: '178.00',
        product_info: {
          id: 1,
          product_name: '三只松鼠大礼包',
          product_size: '1斤',
          is_del: false,
        },
      },
    ],
    ...overrides,
  };
}

describe('OrderRepository', () => {
  it('locks user_info before user_address FOR SHARE, sorts items by product_id ASC, atomically deducts stock, and computes authoritative totals', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ id: 2 }]) // user_info FOR SHARE
      .mockResolvedValueOnce([{ id: 3 }]) // user_address FOR SHARE
      .mockResolvedValueOnce([
        { id: 1, product_price: '19.99' },
        { id: 5, product_price: '100.00' },
      ]);
    const executeRaw = vi.fn().mockResolvedValue(1);
    const createdOrder = makeOrderRecord({ order_total_amount: '259.97' });
    const orderCreate = vi.fn().mockResolvedValueOnce(createdOrder);

    const tx = {
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      order_info: { create: orderCreate },
    };
    const transaction = vi.fn(
      async (cb: (client: typeof tx) => unknown, _opts?: unknown) => cb(tx),
    );
    const prisma = { $transaction: transaction } as unknown as PrismaService;

    const repo = new OrderRepository(prisma);
    const result = await repo.createOrder({
      orderNo: 'SO00000000000000000000000000000001',
      userId: 2,
      addressId: 3,
      items: [
        { product_id: 5, product_count: 2 },
        { product_id: 1, product_count: 3 },
      ],
    });

    expect(result).toBe(createdOrder);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain(
      'FROM user_info',
    );
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR SHARE');
    expect(String(queryRaw.mock.calls[1][0].join(''))).toContain(
      'FROM user_address',
    );
    expect(String(queryRaw.mock.calls[1][0].join(''))).not.toContain(
      'JOIN user_info',
    );
    expect(String(queryRaw.mock.calls[1][0].join(''))).toContain('FOR SHARE');
    // Must deduct product_id=1 before product_id=5
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(executeRaw.mock.calls[0].slice(1)).toEqual([3, 1, 3]);
    expect(executeRaw.mock.calls[1].slice(1)).toEqual([2, 5, 2]);
    expect(orderCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          order_total_amount: '259.97',
          order_status: '0',
          stock_deducted: true,
        }),
      }),
    );
    // Never writes read-only generated column order_status_code
    expect(orderCreate.mock.calls[0][0].data).not.toHaveProperty(
      'order_status_code',
    );
  });

  it('rejects missing/foreign address with 400 before deducting stock', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ id: 2 }]) // user_info FOR SHARE
      .mockResolvedValueOnce([]); // user_address missing
    const executeRaw = vi.fn();
    const tx = { $queryRaw: queryRaw, $executeRaw: executeRaw };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new OrderRepository(prisma);
    await expect(
      repo.createOrder({
        orderNo: 'SO0001',
        userId: 2,
        addressId: 99,
        items: [{ product_id: 1, product_count: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('rejects deleted/missing user with 404 before locking address or deducting stock', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([]);
    const executeRaw = vi.fn();
    const tx = { $queryRaw: queryRaw, $executeRaw: executeRaw };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new OrderRepository(prisma);
    await expect(
      repo.createOrder({
        orderNo: 'SO0001',
        userId: 999,
        addressId: 3,
        items: [{ product_id: 1, product_count: 1 }],
      }),
    ).rejects.toThrow(NotFoundException);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('distinguishes soft-deleted/missing product (400) vs insufficient stock (409) when atomic UPDATE affects 0 rows', async () => {
    const queryRawDeleted = vi
      .fn()
      .mockResolvedValueOnce([{ id: 2 }])
      .mockResolvedValueOnce([{ id: 3 }])
      .mockResolvedValueOnce([{ id: 1, is_del: 1, stock: 50 }]);
    const txDeleted = {
      $queryRaw: queryRawDeleted,
      $executeRaw: vi.fn().mockResolvedValueOnce(0),
    };
    const repoDeleted = new OrderRepository({
      $transaction: vi.fn(async (cb: (client: typeof txDeleted) => unknown) =>
        cb(txDeleted),
      ),
    } as unknown as PrismaService);

    await expect(
      repoDeleted.createOrder({
        orderNo: 'SO0001',
        userId: 2,
        addressId: 3,
        items: [{ product_id: 1, product_count: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);

    const queryRawLowStock = vi
      .fn()
      .mockResolvedValueOnce([{ id: 2 }])
      .mockResolvedValueOnce([{ id: 3 }])
      .mockResolvedValueOnce([{ id: 1, is_del: 0, stock: 2 }]);
    const txLowStock = {
      $queryRaw: queryRawLowStock,
      $executeRaw: vi.fn().mockResolvedValueOnce(0),
    };
    const repoLowStock = new OrderRepository({
      $transaction: vi.fn(async (cb: (client: typeof txLowStock) => unknown) =>
        cb(txLowStock),
      ),
    } as unknown as PrismaService);

    await expect(
      repoLowStock.createOrder({
        orderNo: 'SO0002',
        userId: 2,
        addressId: 3,
        items: [{ product_id: 1, product_count: 5 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('locks order FOR UPDATE on cancel, restores stock only when stock_deducted=1, and hides foreign orders as 404', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([
      {
        id: 100,
        order_no: 'SO1',
        user_id: 2,
        order_status: '0',
        order_status_code: 0,
        stock_deducted: 1,
      },
    ]);
    const executeRaw = vi.fn().mockResolvedValue(1);
    const orderUpdate = vi.fn().mockResolvedValue({});
    const detailFindMany = vi.fn().mockResolvedValueOnce([
      { product_id: 8, product_count: 1 },
      { product_id: 2, product_count: 3 },
    ]);
    const cancelledRecord = makeOrderRecord({
      order_status: '5',
      order_status_code: 5,
      cancel_at: new Date(),
    });
    const orderFindFirst = vi.fn().mockResolvedValueOnce(cancelledRecord);

    const tx = {
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      order_info: { update: orderUpdate, findFirst: orderFindFirst },
      order_detail_info: { findMany: detailFindMany },
    };
    const repo = new OrderRepository({
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService);

    const updated = await repo.transitionOrder({
      orderNo: 'SO1',
      action: 'cancel',
      actorUserId: 2,
      ownerUserId: 2,
    });
    expect(updated.order_status_code).toBe(OrderStatus.CANCELLED);
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR UPDATE');
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(executeRaw.mock.calls[0].slice(1)).toEqual([3, 2]);
    expect(executeRaw.mock.calls[1].slice(1)).toEqual([1, 8]);

    // Legacy order (stock_deducted = 0) must NOT restore stock on cancel/return
    executeRaw.mockClear();
    detailFindMany.mockClear();
    queryRaw.mockResolvedValueOnce([
      {
        id: 101,
        order_no: 'SO000000000001',
        user_id: 2,
        order_status: '1',
        order_status_code: 1,
        stock_deducted: 0,
      },
    ]);
    orderFindFirst.mockResolvedValueOnce(
      makeOrderRecord({
        id: 101,
        order_no: 'SO000000000001',
        order_status: '5',
        order_status_code: 5,
        stock_deducted: false,
        cancel_at: new Date(),
      }),
    );

    const legacyCancelled = await repo.transitionOrder({
      orderNo: 'SO000000000001',
      action: 'cancel',
      actorUserId: 2,
      ownerUserId: 2,
    });
    expect(legacyCancelled.order_status_code).toBe(OrderStatus.CANCELLED);
    expect(detailFindMany).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();

    // Foreign buyer receives 404
    queryRaw.mockResolvedValueOnce([
      {
        id: 100,
        order_no: 'SO1',
        user_id: 2,
        order_status: '0',
        order_status_code: 0,
        stock_deducted: 1,
      },
    ]);
    await expect(
      repo.transitionOrder({
        orderNo: 'SO1',
        action: 'cancel',
        actorUserId: 99,
        ownerUserId: 99,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects soft-deleting non-terminal orders with 409 and cascades soft-delete for terminal orders', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 100, order_status: '1', order_status_code: 1 },
      ])
      .mockResolvedValueOnce([
        { id: 100, order_status: '5', order_status_code: 5 },
      ]);
    const orderUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const detailUpdateMany = vi.fn().mockResolvedValue({ count: 2 });

    const tx = {
      $queryRaw: queryRaw,
      order_info: { updateMany: orderUpdateMany },
      order_detail_info: { updateMany: detailUpdateMany },
    };
    const repo = new OrderRepository({
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService);

    await expect(repo.softDeleteTerminalOrder('SO1', 1)).rejects.toThrow(
      ConflictException,
    );
    expect(orderUpdateMany).not.toHaveBeenCalled();

    await expect(repo.softDeleteTerminalOrder('SO1', 1)).resolves.toBe(true);
    expect(orderUpdateMany).toHaveBeenCalledWith({
      where: { id: 100, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
    expect(detailUpdateMany).toHaveBeenCalledWith({
      where: { order_id: 100, is_del: false },
      data: { is_del: true, deleted_by: 1 },
    });
  });

  it('detects both Prisma P2002 and MariaDB adapter unique order_no violations', () => {
    expect(
      isOrderNoUniqueViolation({
        code: 'P2002',
        meta: { target: ['uk_order_info_order_no'] },
      }),
    ).toBe(true);
    expect(
      isOrderNoUniqueViolation({
        meta: {
          driverAdapterError: {
            cause: {
              kind: 'UniqueConstraintViolation',
              constraint: { index: 'uk_order_info_order_no' },
            },
          },
        },
      }),
    ).toBe(true);
    expect(isOrderNoUniqueViolation(new Error('other error'))).toBe(false);
  });
});
