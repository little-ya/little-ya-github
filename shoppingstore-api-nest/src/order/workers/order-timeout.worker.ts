import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import {
  QUEUE_CONFIG,
  type OrderTimeoutJobData,
} from '../../queue/order-timeout.interface.js';
import {
  createBullMqWorkerConnection,
  ORDER_TIMEOUT_QUEUE_NAME,
  withTimeout,
  type QueueConfig,
} from '../../queue/queue-config.js';
import { OrderService } from '../services/order.service.js';

const WORKER_SHUTDOWN_TIMEOUT_MS = 1_500;

@Injectable()
export class OrderTimeoutWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderTimeoutWorker.name);
  private connection: Redis | null = null;
  private worker: Worker<OrderTimeoutJobData> | null = null;

  constructor(
    @Inject(QUEUE_CONFIG)
    private readonly queueConfig: QueueConfig,
    private readonly orderService: OrderService,
  ) {}

  onModuleInit(): void {
    if (this.queueConfig.driver !== 'bullmq' || !this.queueConfig.redisUrl) {
      return;
    }

    this.connection = createBullMqWorkerConnection(this.queueConfig.redisUrl);
    this.connection.on('error', (error: Error) => {
      this.logger.warn(`BullMQ Worker Redis 连接异常: ${error.message}`);
    });

    this.worker = new Worker<OrderTimeoutJobData>(
      ORDER_TIMEOUT_QUEUE_NAME,
      async (job: Job<OrderTimeoutJobData>) => {
        return this.orderService.cancelExpiredOrder(job.data.orderNo);
      },
      {
        connection: this.connection,
        prefix: this.queueConfig.bullmqPrefix,
        concurrency: 5,
      },
    );

    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `订单超时取消任务执行失败 (jobId=${job?.id ?? 'unknown'}, orderNo=${job?.data?.orderNo ?? 'unknown'}): ${error.message}`,
      );
    });
    this.worker.on('error', (error) => {
      this.logger.warn(`BullMQ Worker 内部错误: ${error.message}`);
    });
  }

  /** 仅测试使用 */
  getWorker(): Worker<OrderTimeoutJobData> | null {
    return this.worker;
  }

  async onModuleDestroy(): Promise<void> {
    const isReady = this.connection?.status === 'ready';
    if (!isReady && this.connection) {
      this.connection.disconnect();
    }
    if (this.worker) {
      try {
        await withTimeout(
          this.worker.close(!isReady),
          WORKER_SHUTDOWN_TIMEOUT_MS,
          '关闭 BullMQ Worker',
        );
      } catch (error) {
        this.logger.warn(
          `关闭 BullMQ Worker 失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      this.worker = null;
    }

    if (this.connection) {
      try {
        if (this.connection.status === 'ready') {
          await withTimeout(
            this.connection.quit(),
            WORKER_SHUTDOWN_TIMEOUT_MS,
            '关闭 BullMQ Worker Redis 连接',
          );
        } else {
          this.connection.disconnect();
        }
      } catch {
        this.connection.disconnect();
      }
      this.connection = null;
    }
  }
}
