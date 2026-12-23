import { InternalServerErrorException } from '@nestjs/common';

export enum OrderStatus {
  PENDING_PAYMENT = 0,
  PENDING_SHIPMENT = 1,
  SHIPPED = 2,
  RETURNED = 3,
  COMPLETED = 4,
  CANCELLED = 5,
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  [OrderStatus.PENDING_PAYMENT]: '待付款',
  [OrderStatus.PENDING_SHIPMENT]: '待发货',
  [OrderStatus.SHIPPED]: '已发货',
  [OrderStatus.RETURNED]: '已退货',
  [OrderStatus.COMPLETED]: '已完成',
  [OrderStatus.CANCELLED]: '已取消',
};

export const TERMINAL_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.RETURNED,
  OrderStatus.COMPLETED,
  OrderStatus.CANCELLED,
]);

const VALID_STATUS_PATTERN = /^[0-5]$/;

export function isValidOrderStatus(value: number): value is OrderStatus {
  return (
    Number.isInteger(value) &&
    value >= OrderStatus.PENDING_PAYMENT &&
    value <= OrderStatus.CANCELLED
  );
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.has(status);
}

export function toDbOrderStatus(status: OrderStatus): string {
  return String(status);
}

export function parseOrderStatus(
  statusCode: number | null | undefined,
  rawStatus: string,
): OrderStatus {
  if (
    statusCode !== null &&
    statusCode !== undefined &&
    isValidOrderStatus(Number(statusCode))
  ) {
    return Number(statusCode) as OrderStatus;
  }

  const trimmed = rawStatus.trim();
  if (VALID_STATUS_PATTERN.test(trimmed)) {
    return Number(trimmed) as OrderStatus;
  }

  throw new InternalServerErrorException(`非法的订单状态值: ${rawStatus}`);
}
