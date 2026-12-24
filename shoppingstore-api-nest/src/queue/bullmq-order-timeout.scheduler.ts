import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type {
  OrderTimeoutJobData,
  OrderTimeoutScheduler,
} from './order-timeout.interface.js';
import {
  buildOrderTimeoutJobId,
  createBullMqProducerConnection,
  ORDER_TIMEOUT_JOB_NAME,
  ORDER_TIMEOUT_QUEUE_NAME,
  withTimeout,
  type QueueConfig,
} from './queue-config.js';

const PRODUCER_OP_TIMEOUT_MS = 1_500;
const SHUTDOWN_TIMEOUT_MS = 1_000;

export class BullMqOrderTimeoutScheduler
  implements OrderTimeoutScheduler, OnModuleDestroy
{
  private readonly logger = new Logger(BullMqOrderTimeoutScheduler.name);
  private readonly connection: Redis;
  private readonly queue: Queue<OrderTimeoutJobData>;

  constructor(private readonly config: QueueConfig) {
    if (!config.redisUrl) {
      throw new Error('BullMqOrderTimeoutScheduler 需要有效的 REDIS_URL');
    }

    this.connection = createBullMqProducerConnection(config.redisUrl);
    this.connection.on('error', (error: Error) => {
      this.logger.warn(`BullMQ Queue Redis 连接异常: ${error.message}`);
    });

    this.queue = new Queue<OrderTimeoutJobData>(ORDER_TIMEOUT_QUEUE_NAME, {
      connection: this.connection,
      prefix: config.bullmqPrefix,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2_000,
        },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
    this.queue.on('error', (error: Error) => {
      this.logger.warn(`BullMQ Queue 运行异常: ${error.message}`);
    });
  }

  /** 仅测试使用：用于断言真实队列中的延时任务 */
  getQueue(): Queue<OrderTimeoutJobData> {
    return this.queue;
  }

  private assertConnectionAvailable(): void {
    const status = this.connection.status;
    if (status === 'reconnecting' || status === 'close' || status === 'end') {
      throw new Error(`BullMQ Redis 连接不可用 (status=${status})`);
    }
  }

  async scheduleCancel(orderNo: string, delayMs?: number): Promise<void> {
    this.assertConnectionAvailable();
    const jobId = buildOrderTimeoutJobId(orderNo);
    const delay = delayMs ?? this.config.orderCancelTimeoutMs;
    await withTimeout(
      this.queue.add(
        ORDER_TIMEOUT_JOB_NAME,
        { orderNo },
        {
          jobId,
          delay,
        },
      ),
      PRODUCER_OP_TIMEOUT_MS,
      `BullMQ 投递订单超时任务 (${orderNo})`,
    );
  }

  async cancelScheduled(orderNo: string): Promise<void> {
    // 失败由 OrderService.cancelOrderTimeoutSafely 统一记录业务上下文，避免双层吞错
    this.assertConnectionAvailable();
    const jobId = buildOrderTimeoutJobId(orderNo);
    await withTimeout(
      (async () => {
        const job = await this.queue.getJob(jobId);
        if (job) {
          await job.remove();
        }
      })(),
      PRODUCER_OP_TIMEOUT_MS,
      `BullMQ 撤回订单超时任务 (${orderNo})`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    const isReady = this.connection.status === 'ready';
    if (!isReady) {
      this.connection.disconnect();
    }
    try {
      await withTimeout(
        this.queue.close(),
        SHUTDOWN_TIMEOUT_MS,
        '关闭 BullMQ Queue',
      );
    } catch (error) {
      this.logger.warn(
        `关闭 BullMQ Queue 失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    try {
      if (this.connection.status === 'ready') {
        await withTimeout(
          this.connection.quit(),
          SHUTDOWN_TIMEOUT_MS,
          '关闭 BullMQ Queue Redis 连接',
        );
      } else {
        this.connection.disconnect();
      }
    } catch {
      this.connection.disconnect();
    }
  }
}
