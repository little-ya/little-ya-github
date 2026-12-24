export const QUEUE_CONFIG = Symbol('QUEUE_CONFIG');
export const ORDER_TIMEOUT_SCHEDULER = Symbol('ORDER_TIMEOUT_SCHEDULER');

export interface OrderTimeoutJobData {
  orderNo: string;
}

export interface OrderTimeoutScheduler {
  scheduleCancel(orderNo: string, delayMs?: number): Promise<void>;
  cancelScheduled(orderNo: string): Promise<void>;
}
