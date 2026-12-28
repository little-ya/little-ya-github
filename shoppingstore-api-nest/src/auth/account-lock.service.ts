import { createHash } from 'node:crypto';
import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

// 锁等待 3s，远小于承载会话锁的 10s 事务超时，避免触碰 Prisma 默认 5s 超时
const ACCOUNT_LOCK_TIMEOUT_SECONDS = 3;
const ACCOUNT_LOCK_TX_TIMEOUT_MS = 10_000;
// 限制同时占用锁会话的并发数，确保连接池始终保留空闲连接给自动提交读写
const MAX_CONCURRENT_ACCOUNT_LOCKS = 4;

export function normalizeAccountForLock(account: string): string {
  // 对齐 MySQL utf8mb4_general_ci 大小写与常见拉丁变音符不敏感比较（如 'Äbc' 与 'Abc'）
  return account
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function buildAccountLockKey(account: string): string {
  const normalized = normalizeAccountForLock(account);
  const digest = createHash('sha256')
    .update(normalized)
    .digest('hex')
    .slice(0, 32);
  return `auth:reg:${digest}`;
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
export class AccountLockService {
  private readonly logger = new Logger(AccountLockService.name);
  private readonly accountLocks = new Map<string, Promise<void>>();
  private activeLockHolders = 0;
  private readonly lockWaitQueue: Array<() => void> = [];

  constructor(private readonly prisma: PrismaService) {}

  async withAccountLock<T>(account: string, fn: () => Promise<T>): Promise<T> {
    const trimmedAccount = account.trim();
    const processKey = normalizeAccountForLock(trimmedAccount);
    return this.withProcessAccountLock(processKey, () =>
      this.withAdvisoryLock(trimmedAccount, fn),
    );
  }

  private async withAdvisoryLock<T>(
    trimmedAccount: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const fallbackLogKey = buildAccountLockKey(trimmedAccount);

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
                  'auth:reg:',
                  LEFT(
                    SHA2(
                      WEIGHT_STRING(
                        CAST(${trimmedAccount} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
                      ),
                      256
                    ),
                    32
                  )
                ),
                ${ACCOUNT_LOCK_TIMEOUT_SECONDS}
              ) AS locked,
              CONCAT(
                'auth:reg:',
                LEFT(
                  SHA2(
                    WEIGHT_STRING(
                      CAST(${trimmedAccount} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
                    ),
                    256
                  ),
                  32
                )
              ) AS lockKey
          `;
          if (Number(lockRows[0]?.locked) !== 1) {
            throw new ConflictException('账号操作请求处理中，请稍后重试');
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
              this.logger.warn(
                `Failed to release account lock ${resolvedLockKey}: ${
                  releaseError instanceof Error
                    ? releaseError.message
                    : String(releaseError)
                }`,
              );
            }
          }
        },
        { timeout: ACCOUNT_LOCK_TX_TIMEOUT_MS },
      );
    } catch (error) {
      if (isPrismaUniqueError(error)) {
        throw new ConflictException('账号已存在');
      }
      throw error;
    }
  }

  private async withProcessAccountLock<T>(
    account: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const prev = this.accountLocks.get(account) ?? Promise.resolve();
    let releaseAccount!: () => void;
    const next = new Promise<void>((resolve) => {
      releaseAccount = resolve;
    });
    const tail = prev.then(() => next);
    this.accountLocks.set(account, tail);

    await prev;
    await this.acquireLockSlot();
    try {
      return await fn();
    } finally {
      this.releaseLockSlot();
      releaseAccount();
      if (this.accountLocks.get(account) === tail) {
        this.accountLocks.delete(account);
      }
    }
  }

  private async acquireLockSlot(): Promise<void> {
    if (this.activeLockHolders < MAX_CONCURRENT_ACCOUNT_LOCKS) {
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
