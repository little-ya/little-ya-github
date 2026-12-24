import {
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  assertOrderTransition,
  type OrderAction,
} from './order-state-machine.js';
import {
  isTerminalOrderStatus,
  OrderStatus,
  parseOrderStatus,
} from './order-status.enum.js';

const ALL_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.PENDING_SHIPMENT,
  OrderStatus.SHIPPED,
  OrderStatus.RETURNED,
  OrderStatus.COMPLETED,
  OrderStatus.CANCELLED,
];

const ALL_ACTIONS: OrderAction[] = [
  'pay',
  'ship',
  'confirm',
  'cancel',
  'adminCancel',
  'timeoutCancel',
  'return',
];

const ALLOWED_KEY_MAP = new Map<
  string,
  { nextStatus: OrderStatus; timestampField: string; restoreStock: boolean }
>([
  [
    `${OrderStatus.PENDING_PAYMENT}:pay`,
    {
      nextStatus: OrderStatus.PENDING_SHIPMENT,
      timestampField: 'pay_at',
      restoreStock: false,
    },
  ],
  [
    `${OrderStatus.PENDING_PAYMENT}:cancel`,
    {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  ],
  [
    `${OrderStatus.PENDING_PAYMENT}:adminCancel`,
    {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  ],
  [
    `${OrderStatus.PENDING_PAYMENT}:timeoutCancel`,
    {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  ],
  [
    `${OrderStatus.PENDING_SHIPMENT}:ship`,
    {
      nextStatus: OrderStatus.SHIPPED,
      timestampField: 'ship_at',
      restoreStock: false,
    },
  ],
  [
    `${OrderStatus.PENDING_SHIPMENT}:cancel`,
    {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  ],
  [
    `${OrderStatus.PENDING_SHIPMENT}:adminCancel`,
    {
      nextStatus: OrderStatus.CANCELLED,
      timestampField: 'cancel_at',
      restoreStock: true,
    },
  ],
  [
    `${OrderStatus.SHIPPED}:confirm`,
    {
      nextStatus: OrderStatus.COMPLETED,
      timestampField: 'finish_at',
      restoreStock: false,
    },
  ],
  [
    `${OrderStatus.SHIPPED}:return`,
    {
      nextStatus: OrderStatus.RETURNED,
      timestampField: 'return_at',
      restoreStock: true,
    },
  ],
]);

describe('OrderStateMachine & OrderStatus', () => {
  it('enforces the complete 6x6 status-action transition matrix', () => {
    for (const status of ALL_STATUSES) {
      for (const action of ALL_ACTIONS) {
        const expected = ALLOWED_KEY_MAP.get(`${status}:${action}`);
        if (expected) {
          expect(assertOrderTransition(status, action)).toEqual(expected);
        } else {
          expect(() => assertOrderTransition(status, action)).toThrow(
            ConflictException,
          );
        }
      }
    }
  });

  it('distinguishes terminal vs active order statuses', () => {
    expect(isTerminalOrderStatus(OrderStatus.PENDING_PAYMENT)).toBe(false);
    expect(isTerminalOrderStatus(OrderStatus.PENDING_SHIPMENT)).toBe(false);
    expect(isTerminalOrderStatus(OrderStatus.SHIPPED)).toBe(false);
    expect(isTerminalOrderStatus(OrderStatus.RETURNED)).toBe(true);
    expect(isTerminalOrderStatus(OrderStatus.COMPLETED)).toBe(true);
    expect(isTerminalOrderStatus(OrderStatus.CANCELLED)).toBe(true);
  });

  it('parses valid statusCode or fallback rawStatus and rejects invalid database values', () => {
    expect(parseOrderStatus(4, '0')).toBe(OrderStatus.COMPLETED);
    expect(parseOrderStatus(null, '5')).toBe(OrderStatus.CANCELLED);
    expect(parseOrderStatus(undefined, '3')).toBe(OrderStatus.RETURNED);
    expect(() => parseOrderStatus(null, '9')).toThrow(
      InternalServerErrorException,
    );
    expect(() => parseOrderStatus(null, 'abc')).toThrow(
      InternalServerErrorException,
    );
  });
});
