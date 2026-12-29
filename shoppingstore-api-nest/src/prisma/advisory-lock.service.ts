import { createHash } from 'node:crypto';
import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';

// 外层会话锁等待 3s；内层事务受 NESTED_LOCKED_TX_OPTIONS 限制最多 5.5s（1.5s maxWait + 4s timeout），
// 外层承载锁会话超时设为 15s，确保即使最坏路径也至少保留 6.5s 余量完成 RELEASE_LOCK
export const ADVISORY_LOCK_WAIT_SECONDS = 3;
export const ADVISORY_LOCK_TX_TIMEOUT_MS = 15_000;
// 全局共享信号量：默认 10 连接池下最多 4 个外层持锁会话 + 最多 4 个内层嵌套读写事务 = 8 连接，
// 始终保留至少 2 条空闲连接供常规查询与避免连接池自死锁
export const MAX_CONCURRENT_ADVISORY_LOCKS = 4;

export const NESTED_LOCKED_TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 1_500,
  timeout: 4_000,
} as const;

export interface AdvisoryLockOptions {
  namespace: string;
  key: string;
  duplicateMessage: string;
  busyMessage: string;
  txTimeoutMs?: number;
}

export function normalizeLockKey(rawKey: string): string {
  // 对齐 MySQL utf8mb4_general_ci 大小写与常见拉丁变音符不敏感比较（如 'Äbc' 与 'Abc'）
  return rawKey
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function buildAdvisoryLockKey(
  namespace: string,
  rawKey: string,
): string {
  const normalized = normalizeLockKey(rawKey);
  const digest = createHash('sha256')
    .update(normalized)
    .digest('hex')
    .slice(0, 32);
  return `${namespace}${digest}`;
}

export function isPrismaUniqueError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class AdvisoryLockService {
  private readonly logger = new Logger(AdvisoryLockService.name);
  private readonly processLocks = new Map<string, Promise<void>>();
  private activeLockHolders = 0;
  private readonly lockWaitQueue: Array<() => void> = [];

  constructor(private readonly prisma: PrismaService) {}

  async withLock<T>(
    options: AdvisoryLockOptions,
    fn: () => Promise<T>,
  ): Promise<T> {
    const trimmedKey = options.key.trim();
    const processKey = `${options.namespace}${normalizeLockKey(trimmedKey)}`;
    return this.withProcessLock(processKey, () =>
      this.withMysqlAdvisoryLock(
        options.namespace,
        trimmedKey,
        options.duplicateMessage,
        options.busyMessage,
        options.txTimeoutMs ?? ADVISORY_LOCK_TX_TIMEOUT_MS,
        fn,
      ),
    );
  }

  private async withMysqlAdvisoryLock<T>(
    namespace: string,
    trimmedKey: string,
    duplicateMessage: string,
    busyMessage: string,
    txTimeoutMs: number,
    fn: () => Promise<T>,
  ): Promise<T> {
    const fallbackLogKey = buildAdvisoryLockKey(namespace, trimmedKey);

    try {
      return await this.prisma.$transaction(
        async (lockTx) => {
          // 使用 MySQL 自身 utf8mb4_general_ci 排序权重（WEIGHT_STRING）计算锁键并同时返回，
          // 确保 GET_LOCK、RELEASE_LOCK 与告警日志使用完全一致的锁名
          const lockRows = await lockTx.$queryRaw<
            Array<{
              locked: number | bigint | null;
              lockKey?: string | null;
            }>
          >`
            SELECT
              GET_LOCK(
                CONCAT(
                  ${namespace},
                  LEFT(
                    SHA2(
                      WEIGHT_STRING(
                        CAST(${trimmedKey} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
                      ),
                      256
                    ),
                    32
                  )
                ),
                ${ADVISORY_LOCK_WAIT_SECONDS}
              ) AS locked,
              CONCAT(
                ${namespace},
                LEFT(
                  SHA2(
                    WEIGHT_STRING(
                      CAST(${trimmedKey} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
                    ),
                    256
                  ),
                  32
                )
              ) AS lockKey
          `;
          if (Number(lockRows[0]?.locked) !== 1) {
            throw new ConflictException(busyMessage);
          }

          const resolvedLockKey =
            typeof lockRows[0]?.lockKey === 'string' &&
            lockRows[0].lockKey.length > 0
              ? lockRows[0].lockKey
              : fallbackLogKey;

          try {
            return await fn();
          } finally {
            try {
              await lockTx.$queryRaw`SELECT RELEASE_LOCK(${resolvedLockKey})`;
            } catch (releaseError) {
              this.logger.error(
                `Failed to release MySQL advisory lock ${resolvedLockKey} (session lock may linger until connection reset): ${
                  releaseError instanceof Error
                    ? releaseError.message
                    : String(releaseError)
                }`,
              );
            }
          }
        },
        { timeout: txTimeoutMs },
      );
    } catch (error) {
      if (isPrismaUniqueError(error)) {
        throw new ConflictException(duplicateMessage);
      }
      throw error;
    }
  }

  private async withProcessLock<T>(
    lockKey: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const prev = this.processLocks.get(lockKey) ?? Promise.resolve();
    let releaseLock!: () => void;
    const next = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const tail = prev.then(() => next);
    this.processLocks.set(lockKey, tail);

    await prev;
    await this.acquireLockSlot();
    try {
      return await fn();
    } finally {
      this.releaseLockSlot();
      releaseLock();
      if (this.processLocks.get(lockKey) === tail) {
        this.processLocks.delete(lockKey);
      }
    }
  }

  private async acquireLockSlot(): Promise<void> {
    if (this.activeLockHolders < MAX_CONCURRENT_ADVISORY_LOCKS) {
      this.activeLockHolders += 1;
      return;
    }
    // 槽位由 releaseLockSlot 直接交接给队首等待者，避免微任务间隙被插队
    await new Promise<void>((resolve) => {
      this.lockWaitQueue.push(resolve);
    });
  }

  private releaseLockSlot(): void {
    const nextWaiter = this.lockWaitQueue.shift();
    if (nextWaiter) {
      nextWaiter();
      return;
    }
    this.activeLockHolders -= 1;
  }
}
