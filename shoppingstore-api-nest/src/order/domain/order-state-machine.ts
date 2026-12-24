import { ConflictException } from '@nestjs/common';
import { ORDER_STATUS_LABELS, OrderStatus } from './order-status.enum.js';

export type OrderAction =
  | 'pay'
  | 'ship'
  | 'confirm'
  | 'cancel'
  | 'adminCancel'
  | 'timeoutCancel'
  | 'return';

export type OrderTimestampField =
  'pay_at' | 'ship_at' | 'return_at' | 'finish_at' | 'cancel_at';

export interface OrderTransitionSpec {
  nextStatus: OrderStatus;
  timestampField: OrderTimestampField;
  restoreStock: boolean;
}

const ACTION_LABELS: Record<OrderAction, string> = {
  pay: '支付',
  ship: '发货',
  confirm: '确认收货',
  cancel: '取消订单',
  adminCancel: '取消订单',
  timeoutCancel: '超时自动取消',
  return: '申请退货',
};

const ORDER_TRANSITIONS: Record<
  OrderStatus,
  Partial<Record<OrderAction, OrderTransitionSpec>>
> = {
  [OrderStatus.PENDING_PAYMENT]: {
    pay: {
      nextStatus: OrderStatus.PENDING_SHIPMENT,
      timestampField: 'pay_at',
      restoreStock: false,
    },
    cancel: {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
    adminCancel: {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
    timeoutCancel: {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  },
  [OrderStatus.PENDING_SHIPMENT]: {
    ship: {
      nextStatus: OrderStatus.SHIPPED,
      timestampField: 'ship_at',
      restoreStock: false,
    },
    cancel: {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
    adminCancel: {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  },
  [OrderStatus.SHIPPED]: {
    confirm: {
      nextStatus: OrderStatus.COMPLETED,
      timestampField: 'finish_at',
      restoreStock: false,
    },
    return: {
      nextStatus: OrderStatus.RETURNED,
      timestampField: 'return_at',
      restoreStock: true,
    },
  },
  [OrderStatus.RETURNED]: {},
  [OrderStatus.COMPLETED]: {},
  [OrderStatus.CANCELLED]: {},
};

export function assertOrderTransition(
  currentStatus: OrderStatus,
  action: OrderAction,
): OrderTransitionSpec {
  const spec = ORDER_TRANSITIONS[currentStatus][action];
  if (!spec) {
    throw new ConflictException(
      `当前订单状态为「${ORDER_STATUS_LABELS[currentStatus]}」，不允许执行「${ACTION_LABELS[action]}」操作`,
    );
  }
  return spec;
}
