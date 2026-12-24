import type { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { validateRedisUrl } from '../cache/cache-config.js';

export type QueueDriver = 'bullmq' | 'memory' | 'noop';

export const ORDER_TIMEOUT_QUEUE_NAME = 'order-timeout';
export const ORDER_TIMEOUT_JOB_NAME = 'cancel-unpaid-order';
export const DEFAULT_ORDER_CANCEL_TIMEOUT_MS = 1_800_000;
export const MIN_ORDER_CANCEL_TIMEOUT_MS = 100;

export interface QueueConfig {
  driver: QueueDriver;
  redisUrl?: string;
  bullmqPrefix: string;
  orderCancelTimeoutMs: number;
}

const VALID_QUEUE_DRIVERS = new Set<QueueDriver>(['bullmq', 'memory', 'noop']);

export function buildOrderTimeoutJobId(orderNo: string): string {
  // BullMQ 禁止 custom jobId 包含冒号 ":"，使用双下划线拼接
  return `order-timeout__${orderNo}`;
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} 超时 (${timeoutMs}ms)`));
    }, timeoutMs);
    timer.unref();

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Queue 生产端专用连接：禁止离线无限排队，超时快速失败，确保 Redis 断连时不阻塞下单/支付/取消 HTTP 接口。
 */
export function createBullMqProducerConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    enableReadyCheck: false,
    connectTimeout: 2_000,
    commandTimeout: 1_500,
    retryStrategy: (times) => Math.min(times * 250, 3_000),
  });
}

/**
 * Worker 消费端专用连接：BullMQ 阻塞式拉取要求 maxRetriesPerRequest 必须为 null。
 */
export function createBullMqWorkerConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 5_000,
    retryStrategy: (times) => Math.min(times * 250, 3_000),
  });
}

export function readQueueConfig(config?: ConfigService): QueueConfig {
  const rawDriver = (
    config?.get<string>('QUEUE_DRIVER') ?? process.env.QUEUE_DRIVER
  )
    ?.trim()
    .toLowerCase();

  let driver: QueueDriver;
  let redisUrl: string | undefined;

  if (rawDriver) {
    if (!VALID_QUEUE_DRIVERS.has(rawDriver as QueueDriver)) {
      throw new Error('QUEUE_DRIVER 仅支持 bullmq、memory 或 noop');
    }
    driver = rawDriver as QueueDriver;
    if (driver === 'bullmq') {
      const rawRedisUrl = (
        config?.get<string>('REDIS_URL') ?? process.env.REDIS_URL
      )?.trim();
      if (!rawRedisUrl) {
        throw new Error('QUEUE_DRIVER=bullmq 需要配置有效的 REDIS_URL');
      }
      redisUrl = validateRedisUrl(rawRedisUrl);
    }
  } else {
    const rawRedisUrl = (
      config?.get<string>('REDIS_URL') ?? process.env.REDIS_URL
    )?.trim();
    redisUrl = rawRedisUrl ? validateRedisUrl(rawRedisUrl) : undefined;
    driver = redisUrl ? 'bullmq' : 'memory';
  }

  const bullmqPrefix =
    (
      config?.get<string>('BULLMQ_PREFIX') ?? process.env.BULLMQ_PREFIX
    )?.trim() || 'shoppingstore';

  const rawTimeout = (
    config?.get<string>('ORDER_CANCEL_TIMEOUT_MS') ??
    process.env.ORDER_CANCEL_TIMEOUT_MS
  )?.trim();
  let orderCancelTimeoutMs = DEFAULT_ORDER_CANCEL_TIMEOUT_MS;
  if (rawTimeout) {
    const parsed = Number(rawTimeout);
    if (!Number.isInteger(parsed) || parsed < MIN_ORDER_CANCEL_TIMEOUT_MS) {
      throw new Error(
        `ORDER_CANCEL_TIMEOUT_MS 必须为大于等于 ${MIN_ORDER_CANCEL_TIMEOUT_MS} 的整数`,
      );
    }
    orderCancelTimeoutMs = parsed;
  }

  return {
    driver,
    redisUrl,
    bullmqPrefix,
    orderCancelTimeoutMs,
  };
}
