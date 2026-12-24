import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullMqOrderTimeoutScheduler } from './bullmq-order-timeout.scheduler.js';
import {
  InMemoryOrderTimeoutScheduler,
  NoopOrderTimeoutScheduler,
} from './in-memory-order-timeout.scheduler.js';
import {
  ORDER_TIMEOUT_SCHEDULER,
  QUEUE_CONFIG,
  type OrderTimeoutScheduler,
} from './order-timeout.interface.js';
import { readQueueConfig, type QueueConfig } from './queue-config.js';

@Global()
@Module({
  providers: [
    {
      provide: QUEUE_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): QueueConfig =>
        readQueueConfig(configService),
    },
    {
      provide: ORDER_TIMEOUT_SCHEDULER,
      inject: [QUEUE_CONFIG],
      useFactory: (queueConfig: QueueConfig): OrderTimeoutScheduler => {
        if (queueConfig.driver === 'bullmq' && queueConfig.redisUrl) {
          return new BullMqOrderTimeoutScheduler(queueConfig);
        }
        if (queueConfig.driver === 'noop') {
          return new NoopOrderTimeoutScheduler();
        }
        return new InMemoryOrderTimeoutScheduler(
          queueConfig.orderCancelTimeoutMs,
        );
      },
    },
  ],
  exports: [QUEUE_CONFIG, ORDER_TIMEOUT_SCHEDULER],
})
export class QueueModule {}
