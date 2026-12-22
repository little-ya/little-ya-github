import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  buildPaginatedResult,
  type PaginatedResult,
} from '../../common/dto/paginated-response.dto.js';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
} from '../../common/dto/pagination-query.dto.js';
import { centsToYuanNumber, toCents } from '../domain/money.util.js';
import { generateOrderNo } from '../domain/order-no.util.js';
import {
  ORDER_STATUS_LABELS,
  parseOrderStatus,
} from '../domain/order-status.enum.js';
import type { CreateOrderDto } from '../dto/create-order.dto.js';
import type {
  AdminOrderDetailDto,
  DeleteOrderResponseDto,
  OrderDetailDto,
} from '../dto/order-response.dto.js';
import type { QueryAdminOrderDto } from '../dto/query-admin-order.dto.js';
import type { QueryOrderDto } from '../dto/query-order.dto.js';
import {
  isOrderNoUniqueViolation,
  OrderRepository,
  type OrderRecord,
} from '../repositories/order.repository.js';

const MAX_ORDER_NO_RETRIES = 3;

function parsePersistedMoneyCents(value: unknown): number {
  try {
    return toCents(value);
  } catch (error) {
    throw new InternalServerErrorException('订单金额数据异常', {
      cause: error,
    });
  }
}

function toOrderDetailDto(
  record: OrderRecord,
  options: { enforceAddressOwner: boolean },
): OrderDetailDto {
  const status = parseOrderStatus(
    record.order_status_code,
    record.order_status,
  );
  const addressMatchesOrderOwner =
    record.user_address.user_id === record.user_id;
  const address =
    options.enforceAddressOwner && !addressMatchesOrderOwner
      ? null
      : {
          id: record.user_address.id,
          receiver_name: record.user_address.receiver_name,
          receiver_phone: record.user_address.receiver_phone,
          province: record.user_address.province,
          city: record.user_address.city,
          area: record.user_address.area,
          address_detail: record.user_address.address_detail,
          is_deleted: record.user_address.is_del,
        };

  return {
    order_no: record.order_no,
    order_status: status,
    order_status_label: ORDER_STATUS_LABELS[status],
    order_total_amount: centsToYuanNumber(
      parsePersistedMoneyCents(record.order_total_amount),
    ),
    address,
    items: record.order_detail_info.map((detail) => {
      const unitCents = parsePersistedMoneyCents(detail.product_price);
      return {
        product_id: detail.product_id,
        product_name: detail.product_info.product_name,
        product_size: detail.product_info.product_size,
        product_count: detail.product_count,
        product_price: centsToYuanNumber(unitCents),
        subtotal: centsToYuanNumber(unitCents * detail.product_count),
        product_deleted: detail.product_info.is_del,
      };
    }),
    pay_at: record.pay_at ? record.pay_at.toISOString() : null,
    ship_at: record.ship_at ? record.ship_at.toISOString() : null,
    return_at: record.return_at ? record.return_at.toISOString() : null,
    finish_at: record.finish_at ? record.finish_at.toISOString() : null,
    cancel_at: record.cancel_at ? record.cancel_at.toISOString() : null,
    create_at: record.create_at.toISOString(),
    update_at: record.update_at ? record.update_at.toISOString() : null,
  };
}

function toBuyerOrderDetailDto(record: OrderRecord): OrderDetailDto {
  return toOrderDetailDto(record, { enforceAddressOwner: true });
}

function toAdminOrderDetailDto(record: OrderRecord): AdminOrderDetailDto {
  return Object.assign(
    toOrderDetailDto(record, { enforceAddressOwner: false }),
    {
      buyer: {
        id: record.user_info.id,
        account: record.user_info.account,
        nick_name: record.user_info.nick_name,
      },
    },
  );
}

@Injectable()
export class OrderService {
  constructor(private readonly orderRepository: OrderRepository) {}

  async create(dto: CreateOrderDto, userId: number): Promise<OrderDetailDto> {
    const seenIds = new Set<number>();
    for (const item of dto.items) {
      if (seenIds.has(item.product_id)) {
        throw new BadRequestException('订单商品明细不能包含重复商品');
      }
      seenIds.add(item.product_id);
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_ORDER_NO_RETRIES; attempt += 1) {
      const orderNo = generateOrderNo();
      try {
        const created = await this.orderRepository.createOrder({
          orderNo,
          userId,
          addressId: dto.address_id,
          items: dto.items,
        });
        return toBuyerOrderDetailDto(created);
      } catch (error) {
        if (isOrderNoUniqueViolation(error) && attempt < MAX_ORDER_NO_RETRIES) {
          lastError = error;
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }

  async findUserPage(
    userId: number,
    query: QueryOrderDto,
  ): Promise<PaginatedResult<OrderDetailDto>> {
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    const { items, total } = await this.orderRepository.findPage({
      userId,
      orderStatus: query.order_status,
      orderNo: query.order_no,
      page,
      pageSize,
    });

    return buildPaginatedResult(
      items.map(toBuyerOrderDetailDto),
      total,
      page,
      pageSize,
    );
  }

  async findUserByOrderNo(
    userId: number,
    orderNo: string,
  ): Promise<OrderDetailDto> {
    const record = await this.orderRepository.findActiveByOrderNo(
      orderNo,
      userId,
    );
    if (!record) {
      throw new NotFoundException('订单不存在');
    }
    return toBuyerOrderDetailDto(record);
  }

  async pay(userId: number, orderNo: string): Promise<OrderDetailDto> {
    const updated = await this.orderRepository.transitionOrder({
      orderNo,
      action: 'pay',
      actorUserId: userId,
      ownerUserId: userId,
    });
    return toBuyerOrderDetailDto(updated);
  }

  async cancelByUser(userId: number, orderNo: string): Promise<OrderDetailDto> {
    const updated = await this.orderRepository.transitionOrder({
      orderNo,
      action: 'cancel',
      actorUserId: userId,
      ownerUserId: userId,
    });
    return toBuyerOrderDetailDto(updated);
  }

  async confirmReceipt(
    userId: number,
    orderNo: string,
  ): Promise<OrderDetailDto> {
    const updated = await this.orderRepository.transitionOrder({
      orderNo,
      action: 'confirm',
      actorUserId: userId,
      ownerUserId: userId,
    });
    return toBuyerOrderDetailDto(updated);
  }

  async returnByUser(userId: number, orderNo: string): Promise<OrderDetailDto> {
    const updated = await this.orderRepository.transitionOrder({
      orderNo,
      action: 'return',
      actorUserId: userId,
      ownerUserId: userId,
    });
    return toBuyerOrderDetailDto(updated);
  }

  async findAdminPage(
    query: QueryAdminOrderDto,
  ): Promise<PaginatedResult<AdminOrderDetailDto>> {
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    const { items, total } = await this.orderRepository.findPage({
      userId: query.user_id,
      orderStatus: query.order_status,
      orderNo: query.order_no,
      page,
      pageSize,
    });

    return buildPaginatedResult(
      items.map(toAdminOrderDetailDto),
      total,
      page,
      pageSize,
    );
  }

  async findAdminByOrderNo(orderNo: string): Promise<AdminOrderDetailDto> {
    const record = await this.orderRepository.findActiveByOrderNo(orderNo);
    if (!record) {
      throw new NotFoundException('订单不存在');
    }
    return toAdminOrderDetailDto(record);
  }

  async shipByAdmin(
    adminUserId: number,
    orderNo: string,
  ): Promise<AdminOrderDetailDto> {
    const updated = await this.orderRepository.transitionOrder({
      orderNo,
      action: 'ship',
      actorUserId: adminUserId,
    });
    return toAdminOrderDetailDto(updated);
  }

  async cancelByAdmin(
    adminUserId: number,
    orderNo: string,
  ): Promise<AdminOrderDetailDto> {
    const updated = await this.orderRepository.transitionOrder({
      orderNo,
      action: 'adminCancel',
      actorUserId: adminUserId,
    });
    return toAdminOrderDetailDto(updated);
  }

  async removeByAdmin(
    adminUserId: number,
    orderNo: string,
  ): Promise<DeleteOrderResponseDto> {
    const deleted = await this.orderRepository.softDeleteTerminalOrder(
      orderNo,
      adminUserId,
    );
    if (!deleted) {
      throw new NotFoundException('订单不存在');
    }
    return { order_no: orderNo, deleted: true };
  }
}
