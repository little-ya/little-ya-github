import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MAX_ORDER_ITEM_COUNT } from '../../common/constants/order-limits.js';
import { calculateOrderTotals } from '../../common/utils/money.util.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  assertOrderTransition,
  type OrderAction,
} from '../domain/order-state-machine.js';
import {
  isTerminalOrderStatus,
  OrderStatus,
  parseOrderStatus,
  toDbOrderStatus,
} from '../domain/order-status.enum.js';
import { MAX_ORDER_ITEMS } from '../dto/create-order.dto.js';

export interface OrderDetailRecord {
  product_id: number;
  product_count: number;
  product_price: unknown;
  product_info: {
    id: number;
    product_name: string;
    product_size: string;
    is_del: boolean;
  };
}

export interface OrderAddressRecord {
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

export interface OrderBuyerRecord {
  id: number;
  account: string;
  nick_name: string;
}

export interface OrderRecord {
  id: number;
  order_no: string;
  user_id: number;
  address_id: number;
  order_total_amount: unknown;
  order_status: string;
  order_status_code: number | null;
  pay_at: Date | null;
  ship_at: Date | null;
  return_at: Date | null;
  finish_at: Date | null;
  cancel_at: Date | null;
  stock_deducted: boolean;
  create_at: Date;
  update_at: Date | null;
  user_address: OrderAddressRecord;
  user_info: OrderBuyerRecord;
  order_detail_info: OrderDetailRecord[];
}

export interface CreateOrderItemInput {
  product_id: number;
  product_count: number;
}

export interface OrderPageFilter {
  userId?: number;
  orderStatus?: OrderStatus;
  orderNo?: string;
  page: number;
  pageSize: number;
}

interface LockedOrderRow {
  id: number;
  order_no: string;
  user_id: number;
  order_status: string;
  order_status_code: number | null;
  stock_deducted: number | boolean;
  create_at: Date | string;
}

const ORDER_INCLUDE = {
  user_address: {
    select: {
      id: true,
      user_id: true,
      receiver_name: true,
      receiver_phone: true,
      province: true,
      city: true,
      area: true,
      address_detail: true,
      is_del: true,
    },
  },
  user_info: {
    select: {
      id: true,
      account: true,
      nick_name: true,
    },
  },
  order_detail_info: {
    where: { is_del: false },
    select: {
      product_id: true,
      product_count: true,
      product_price: true,
      product_info: {
        select: {
          id: true,
          product_name: true,
          product_size: true,
          is_del: true,
        },
      },
    },
    orderBy: { id: 'asc' as const },
  },
} as const;

export function isOrderNoUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as {
    code?: unknown;
    errno?: unknown;
    message?: unknown;
    meta?: {
      target?: unknown;
      code?: unknown;
      message?: unknown;
      driverAdapterError?: {
        cause?: {
          kind?: unknown;
          originalCode?: unknown;
          originalMessage?: unknown;
          constraint?: {
            index?: unknown;
            fields?: unknown;
          };
        };
      };
    };
  };
  const adapterCause = candidate.meta?.driverAdapterError?.cause;
  const isUniqueCode =
    candidate.code === 'P2002' ||
    candidate.errno === 1062 ||
    candidate.code === 'ER_DUP_ENTRY' ||
    candidate.meta?.code === '1062' ||
    candidate.meta?.code === 1062 ||
    adapterCause?.kind === 'UniqueConstraintViolation' ||
    adapterCause?.originalCode === '1062' ||
    adapterCause?.originalCode === 1062;
  if (!isUniqueCode) {
    return false;
  }

  const targetText = Array.isArray(candidate.meta?.target)
    ? candidate.meta.target.join(',')
    : typeof candidate.meta?.target === 'string'
      ? candidate.meta.target
      : '';
  const constraintFields = Array.isArray(adapterCause?.constraint?.fields)
    ? adapterCause.constraint.fields.join(',')
    : '';
  const combined = [
    targetText,
    candidate.message,
    candidate.meta?.message,
    adapterCause?.originalMessage,
    adapterCause?.constraint?.index,
    constraintFields,
  ]
    .filter((part): part is string => typeof part === 'string')
    .join(' ');
  return (
    combined.includes('uk_order_info_order_no') || combined.includes('order_no')
  );
}

@Injectable()
export class OrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  findPage(
    filter: OrderPageFilter,
  ): Promise<{ items: OrderRecord[]; total: number }> {
    const where: Prisma.order_infoWhereInput = {
      is_del: false,
      ...(filter.userId !== undefined ? { user_id: filter.userId } : {}),
      ...(filter.orderStatus !== undefined
        ? { order_status_code: filter.orderStatus }
        : {}),
      ...(filter.orderNo ? { order_no: { contains: filter.orderNo } } : {}),
    };

    return this.prisma.$transaction(
      async (tx) => {
        const total = await tx.order_info.count({ where });
        if (total === 0) {
          return { items: [], total: 0 };
        }
        const items = await tx.order_info.findMany({
          where,
          include: ORDER_INCLUDE,
          orderBy: [{ create_at: 'desc' }, { id: 'desc' }],
          skip: (filter.page - 1) * filter.pageSize,
          take: filter.pageSize,
        });
        return { items, total };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  findActiveByOrderNo(
    orderNo: string,
    ownerUserId?: number,
  ): Promise<OrderRecord | null> {
    return this.prisma.order_info.findFirst({
      where: {
        order_no: orderNo,
        is_del: false,
        ...(ownerUserId !== undefined ? { user_id: ownerUserId } : {}),
      },
      include: ORDER_INCLUDE,
    });
  }

  createOrder(input: {
    orderNo: string;
    userId: number;
    addressId: number;
    items: CreateOrderItemInput[];
  }): Promise<OrderRecord> {
    const now = new Date();
    return this.prisma.$transaction(
      async (tx) => {
        // 与 cart / address / createOrderFromCart 保持全仓单向锁序 DAG：
        // user_info -> shopping_car -> user_address -> product_info -> order_info
        const users = await tx.$queryRaw<Array<{ id: number }>>`
          SELECT id FROM user_info WHERE id = ${input.userId} AND is_del = 0 FOR SHARE
        `;
        if (users.length === 0) {
          throw new NotFoundException('用户不存在');
        }
        return this.createOrderInTx(tx, { ...input, now });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  createOrderFromCart(input: {
    orderNo: string;
    userId: number;
    addressId: number;
    cartItemIds?: number[];
  }): Promise<OrderRecord> {
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
        // 和首次加购保持用户、购物车、商品的锁顺序，避免写订单时外键检查反向等待。
        const users = await tx.$queryRaw<Array<{ id: number }>>`
          SELECT id FROM user_info WHERE id = ${input.userId} AND is_del = 0 FOR SHARE
        `;
        if (!users.length) throw new NotFoundException('用户不存在');

        // GET /cart 将同商品历史重复行展示为一项。先按行定位商品，再按商品结算全部有效行。
        const rows = await tx.$queryRaw<
          Array<{
            id: number;
            product_id: number;
            count: number;
            selected: number;
          }>
        >`
          SELECT id, product_id, count, selected
          FROM shopping_car
          WHERE user_id = ${input.userId} AND is_del = 0
          ORDER BY id ASC
          FOR UPDATE
        `;
        const explicitCartIds = input.cartItemIds?.length
          ? new Set(input.cartItemIds)
          : undefined;
        const selectedRows = rows.filter((row) =>
          explicitCartIds
            ? explicitCartIds.has(Number(row.id))
            : Number(row.selected) !== 0,
        );
        if (explicitCartIds && selectedRows.length !== explicitCartIds.size) {
          throw new BadRequestException('部分购物车商品不存在或已移除');
        }
        if (!selectedRows.length) {
          throw new BadRequestException('购物车中没有可结算的商品');
        }
        const selectedProducts = new Set(
          selectedRows.map((row) => Number(row.product_id)),
        );
        const cartRows = rows.filter((row) =>
          selectedProducts.has(Number(row.product_id)),
        );
        let settledRows = cartRows;
        if (!explicitCartIds) {
          const cartProductIds = Array.from(selectedProducts);
          const activeProducts = await tx.$queryRaw<Array<{ id: number }>>(
            Prisma.sql`SELECT id FROM product_info WHERE id IN (${Prisma.join(cartProductIds)}) AND is_del = 0`,
          );
          const activeProductIds = new Set(
            activeProducts.map((row) => Number(row.id)),
          );
          settledRows = cartRows.filter((row) =>
            activeProductIds.has(Number(row.product_id)),
          );
          if (settledRows.length === 0) {
            throw new BadRequestException('购物车中没有可结算的商品');
          }
        }

        const qtyByProduct = new Map<number, number>();
        for (const row of settledRows) {
          const productId = Number(row.product_id);
          const count = Number(row.count);
          if (!Number.isInteger(count) || count < 1) {
            throw new BadRequestException('购物车商品数量异常');
          }
          const nextCount = (qtyByProduct.get(productId) ?? 0) + count;
          if (nextCount > MAX_ORDER_ITEM_COUNT) {
            throw new BadRequestException(
              `单品结算数量不能超过 ${MAX_ORDER_ITEM_COUNT}`,
            );
          }
          qtyByProduct.set(productId, nextCount);
        }

        const items: CreateOrderItemInput[] = Array.from(
          qtyByProduct.entries(),
        ).map(([product_id, product_count]) => ({
          product_id,
          product_count,
        }));
        if (items.length > MAX_ORDER_ITEMS) {
          throw new BadRequestException(
            `单次结算商品种类不能超过 ${MAX_ORDER_ITEMS} 种`,
          );
        }

        const created = await this.createOrderInTx(tx, {
          orderNo: input.orderNo,
          userId: input.userId,
          addressId: input.addressId,
          items,
          now,
        });

        const cartIds = settledRows.map((row) => Number(row.id));
        await tx.shopping_car.updateMany({
          where: {
            id: { in: cartIds },
            user_id: input.userId,
            is_del: false,
          },
          data: {
            is_del: true,
            deleted_by: input.userId,
          },
        });

        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async createOrderInTx(
    tx: Prisma.TransactionClient,
    input: {
      orderNo: string;
      userId: number;
      addressId: number;
      items: CreateOrderItemInput[];
      now: Date;
    },
  ): Promise<OrderRecord> {
    // 严格按 product_id ASC 排序，确保多商品并发下单的锁序 DAG 无环（防 InnoDB 死锁）
    const sortedItems = [...input.items].sort(
      (a, b) => a.product_id - b.product_id,
    );

    // 1. 锁定并校验收货地址（调用方已先锁 user_info FOR SHARE，此处单表锁 user_address 保持单向锁序）
    const lockedAddress = await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id
      FROM user_address
      WHERE id = ${input.addressId}
        AND user_id = ${input.userId}
        AND is_del = 0
      FOR SHARE
    `;
    if (lockedAddress.length === 0) {
      throw new BadRequestException('收货地址不存在或无权使用');
    }

    // 2. 按 product_id ASC 原子条件扣减库存，防超卖
    for (const item of sortedItems) {
      const affected = await tx.$executeRaw`
        UPDATE product_info
        SET stock = stock - ${item.product_count}
        WHERE id = ${item.product_id}
          AND is_del = 0
          AND stock >= ${item.product_count}
      `;
      if (affected === 0) {
        const existing = await tx.$queryRaw<
          Array<{ id: number; is_del: number | boolean; stock: number }>
        >`
          SELECT id, is_del, stock
          FROM product_info
          WHERE id = ${item.product_id}
        `;
        if (existing.length === 0 || Boolean(existing[0].is_del)) {
          throw new BadRequestException('商品不存在或已下架');
        }
        throw new ConflictException('商品库存不足');
      }
    }

    // 3. 在同一事务中读取已加排他锁的商品权威价格（不信任客户端价格）
    const productIds = sortedItems.map((item) => item.product_id);
    const lockedProducts = await tx.$queryRaw<
      Array<{ id: number; product_price: unknown }>
    >(
      Prisma.sql`SELECT id, product_price FROM product_info WHERE id IN (${Prisma.join(productIds)}) AND is_del = 0`,
    );
    const priceById = new Map<number, unknown>(
      lockedProducts.map((row) => [Number(row.id), row.product_price]),
    );

    const pricedInput = sortedItems.map((item) => {
      const price = priceById.get(item.product_id);
      if (price === undefined) {
        throw new BadRequestException('商品不存在或已下架');
      }
      return {
        product_id: item.product_id,
        product_count: item.product_count,
        product_price: price,
      };
    });

    const totals = calculateOrderTotals(pricedInput);

    // 4. 创建订单主表与明细表（绝不写只读生成列 order_status_code）
    return tx.order_info.create({
      data: {
        order_no: input.orderNo,
        user_id: input.userId,
        address_id: input.addressId,
        order_total_amount: totals.totalDecimal,
        order_status: toDbOrderStatus(OrderStatus.PENDING_PAYMENT),
        stock_deducted: true,
        create_at: input.now,
        is_del: false,
        created_by: input.userId,
        order_detail_info: {
          create: totals.lines.map((line) => ({
            product_id: line.product_id,
            product_count: line.product_count,
            product_price: line.unitPriceDecimal,
            create_at: input.now,
            is_del: false,
            created_by: input.userId,
          })),
        },
      },
      include: ORDER_INCLUDE,
    });
  }

  transitionOrder(input: {
    orderNo: string;
    action: OrderAction;
    actorUserId: number;
    ownerUserId?: number;
  }): Promise<OrderRecord> {
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<LockedOrderRow[]>`
          SELECT id, order_no, user_id, order_status, order_status_code, stock_deducted
          FROM order_info
          WHERE order_no = ${input.orderNo}
            AND is_del = 0
          FOR UPDATE
        `;
        if (lockedRows.length === 0) {
          throw new NotFoundException('订单不存在');
        }
        const locked = lockedRows[0];
        if (
          input.ownerUserId !== undefined &&
          Number(locked.user_id) !== input.ownerUserId
        ) {
          throw new NotFoundException('订单不存在');
        }

        const currentStatus = parseOrderStatus(
          locked.order_status_code,
          locked.order_status,
        );
        const spec = assertOrderTransition(currentStatus, input.action);

        await tx.order_info.update({
          where: { id: Number(locked.id) },
          data: {
            order_status: toDbOrderStatus(spec.nextStatus),
            [spec.timestampField]: now,
            updated_by: input.actorUserId,
          },
        });

        // 仅对实际扣减过库存的订单（stock_deducted = true）执行回补，
        // 避免取消/退货 Phase 6 之前未扣库存的历史订单时凭空增加库存
        if (spec.restoreStock && Boolean(Number(locked.stock_deducted))) {
          await this.restoreOrderStockInTx(tx, Number(locked.id));
        }

        const updated = await tx.order_info.findFirst({
          where: { id: Number(locked.id), is_del: false },
          include: ORDER_INCLUDE,
        });
        if (!updated) {
          throw new NotFoundException('订单不存在');
        }
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  softDeleteTerminalOrder(
    orderNo: string,
    deletedBy: number,
  ): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: number;
            order_status: string;
            order_status_code: number | null;
          }>
        >`
          SELECT id, order_status, order_status_code
          FROM order_info
          WHERE order_no = ${orderNo}
            AND is_del = 0
          FOR UPDATE
        `;
        if (lockedRows.length === 0) {
          return false;
        }
        const locked = lockedRows[0];
        const currentStatus = parseOrderStatus(
          locked.order_status_code,
          locked.order_status,
        );
        if (!isTerminalOrderStatus(currentStatus)) {
          throw new ConflictException('仅允许删除已取消、已完成或已退货的订单');
        }

        const orderId = Number(locked.id);
        await tx.order_info.updateMany({
          where: { id: orderId, is_del: false },
          data: {
            is_del: true,
            deleted_by: deletedBy,
          },
        });
        await tx.order_detail_info.updateMany({
          where: { order_id: orderId, is_del: false },
          data: {
            is_del: true,
            deleted_by: deletedBy,
          },
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  cancelPendingOrderIfExpired(
    orderNo: string,
    cutoff: Date,
  ): Promise<{
    cancelled: boolean;
    restoredProductIds: number[];
  }> {
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<LockedOrderRow[]>`
          SELECT id, order_no, user_id, order_status, order_status_code, stock_deducted, create_at
          FROM order_info
          WHERE order_no = ${orderNo}
            AND is_del = 0
          FOR UPDATE
        `;
        if (lockedRows.length === 0) {
          return { cancelled: false, restoredProductIds: [] };
        }
        const locked = lockedRows[0];
        const currentStatus = parseOrderStatus(
          locked.order_status_code,
          locked.order_status,
        );
        if (currentStatus !== OrderStatus.PENDING_PAYMENT) {
          return { cancelled: false, restoredProductIds: [] };
        }
        // 二次校验创建时间截止点，避免任务提前触发或时钟偏移误取消未到期订单
        const createdAt = new Date(locked.create_at);
        if (Number.isNaN(createdAt.getTime()) || createdAt > cutoff) {
          return { cancelled: false, restoredProductIds: [] };
        }

        const spec = assertOrderTransition(currentStatus, 'timeoutCancel');
        await tx.order_info.update({
          where: { id: Number(locked.id) },
          data: {
            order_status: toDbOrderStatus(spec.nextStatus),
            [spec.timestampField]: now,
            updated_by: null,
          },
        });

        const restoredProductIds =
          spec.restoreStock && Boolean(Number(locked.stock_deducted))
            ? await this.restoreOrderStockInTx(tx, Number(locked.id))
            : [];

        return { cancelled: true, restoredProductIds };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async restoreOrderStockInTx(
    tx: Prisma.TransactionClient,
    orderId: number,
  ): Promise<number[]> {
    const details = await tx.order_detail_info.findMany({
      where: { order_id: orderId, is_del: false },
      select: { product_id: true, product_count: true },
      orderBy: { product_id: 'asc' },
    });

    // 汇总并按 product_id ASC 排序回补，兼顾历史可能存在的重复明细与锁序 DAG 一致性
    const qtyByProduct = new Map<number, number>();
    for (const detail of details) {
      qtyByProduct.set(
        detail.product_id,
        (qtyByProduct.get(detail.product_id) ?? 0) + detail.product_count,
      );
    }
    const orderedRestores = Array.from(qtyByProduct.entries()).sort(
      ([a], [b]) => a - b,
    );
    const restoredProductIds: number[] = [];
    for (const [productId, qty] of orderedRestores) {
      await tx.$executeRaw`
        UPDATE product_info
        SET stock = stock + ${qty}
        WHERE id = ${productId}
      `;
      restoredProductIds.push(productId);
    }
    return restoredProductIds;
  }

  async findExpiredPendingOrders(
    cutoff: Date,
    limit = 100,
    afterId = 0,
  ): Promise<Array<{ id: number; order_no: string }>> {
    return this.prisma.order_info.findMany({
      where: {
        order_status_code: OrderStatus.PENDING_PAYMENT,
        is_del: false,
        create_at: { lte: cutoff },
        ...(afterId > 0 ? { id: { gt: afterId } } : {}),
      },
      select: { id: true, order_no: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
  }
}
