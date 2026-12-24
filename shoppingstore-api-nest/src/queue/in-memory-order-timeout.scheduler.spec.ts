import type { OrderTimeoutScheduler } from './order-timeout.interface.js';
import {
  InMemoryOrderTimeoutScheduler,
  NoopOrderTimeoutScheduler,
} from './in-memory-order-timeout.scheduler.js';

describe('InMemoryOrderTimeoutScheduler', () => {
  it('支持投递、撤回与可控触发消费', async () => {
    const scheduler = new InMemoryOrderTimeoutScheduler(5_000);
    await scheduler.scheduleCancel('SO_A');
    await scheduler.scheduleCancel('SO_B', 1_000);

    expect(scheduler.hasPending('SO_A')).toBe(true);
    expect(scheduler.getPending('SO_B')?.delayMs).toBe(1_000);

    await scheduler.cancelScheduled('SO_A');
    expect(scheduler.hasPending('SO_A')).toBe(false);

    const handler = vi.fn().mockResolvedValue({ cancelled: true });
    const result = await scheduler.consumePending('SO_B', handler);
    expect(handler).toHaveBeenCalledWith('SO_B');
    expect(result).toEqual({ cancelled: true });
    expect(scheduler.hasPending('SO_B')).toBe(false);
    expect(await scheduler.consumePending('SO_B', handler)).toBeNull();
  });

  it('NoopOrderTimeoutScheduler 投递与撤回均为空操作', async () => {
    const noop: OrderTimeoutScheduler = new NoopOrderTimeoutScheduler();
    await expect(noop.scheduleCancel('SO_X')).resolves.toBeUndefined();
    await expect(noop.cancelScheduled('SO_X')).resolves.toBeUndefined();
  });
});
