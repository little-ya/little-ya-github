import type { OrderTimeoutScheduler } from './order-timeout.interface.js';
import {
  buildOrderTimeoutJobId,
  DEFAULT_ORDER_CANCEL_TIMEOUT_MS,
} from './queue-config.js';

export interface ScheduledOrderTimeout {
  orderNo: string;
  jobId: string;
  delayMs: number;
  scheduledAt: number;
}

export class InMemoryOrderTimeoutScheduler implements OrderTimeoutScheduler {
  private readonly pending = new Map<string, ScheduledOrderTimeout>();

  constructor(
    private readonly defaultDelayMs: number = DEFAULT_ORDER_CANCEL_TIMEOUT_MS,
  ) {}

  async scheduleCancel(orderNo: string, delayMs?: number): Promise<void> {
    this.pending.set(orderNo, {
      orderNo,
      jobId: buildOrderTimeoutJobId(orderNo),
      delayMs: delayMs ?? this.defaultDelayMs,
      scheduledAt: Date.now(),
    });
  }

  async cancelScheduled(orderNo: string): Promise<void> {
    this.pending.delete(orderNo);
  }

  /** 仅测试使用 */
  hasPending(orderNo: string): boolean {
    return this.pending.has(orderNo);
  }

  /** 仅测试使用 */
  getPending(orderNo: string): ScheduledOrderTimeout | undefined {
    return this.pending.get(orderNo);
  }

  /** 仅测试使用 */
  listPending(): ScheduledOrderTimeout[] {
    return Array.from(this.pending.values());
  }

  /** 仅测试使用 */
  clear(): void {
    this.pending.clear();
  }

  /** 仅测试使用：离线测试手动触发到期消费，真实驱动由 BullMQ Worker 自动消费 */
  async consumePending<T>(
    orderNo: string,
    handler: (orderNo: string) => Promise<T>,
  ): Promise<T | null> {
    if (!this.pending.has(orderNo)) {
      return null;
    }
    this.pending.delete(orderNo);
    return handler(orderNo);
  }
}

export class NoopOrderTimeoutScheduler implements OrderTimeoutScheduler {
  async scheduleCancel(): Promise<void> {
    // noop
  }

  async cancelScheduled(): Promise<void> {
    // noop
  }
}
