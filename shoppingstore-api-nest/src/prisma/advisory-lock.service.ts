import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import {
  type AdvisoryLockConnection,
  type AdvisoryLockPool,
  PrismaService,
} from './prisma.service.js';

export const ADVISORY_LOCK_WAIT_SECONDS = 3;
export const ADVISORY_LOCK_TX_TIMEOUT_MS = 15_000;
export const ADVISORY_LOCK_ACQUIRE_TIMEOUT_MS = 6_000;
export const ADVISORY_LOCK_RELEASE_TIMEOUT_MS = 3_000;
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

const GET_LOCK_SQL = `
  SELECT
    GET_LOCK(
      CONCAT(
        ?,
        LEFT(
          SHA2(
            WEIGHT_STRING(
              CAST(? AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
            ),
            256
          ),
          32
        )
      ),
      ?
    ) AS locked,
    CONCAT(
      ?,
      LEFT(
        SHA2(
          WEIGHT_STRING(
            CAST(? AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
          ),
          256
        ),
        32
      )
    ) AS lockKey
`;

const RELEASE_LOCK_SQL = 'SELECT RELEASE_LOCK(?) AS released';

type RawLockResult = number | bigint | string | null | undefined;

function isMySqlLockSuccess(rawResult: RawLockResult): boolean {
  return rawResult === 1 || rawResult === 1n || rawResult === '1';
}

function classifyGetLockResult(
  rawLocked: RawLockResult,
): 'acquired' | 'busy' | 'error' {
  if (isMySqlLockSuccess(rawLocked)) {
    return 'acquired';
  }
  if (rawLocked === 0 || rawLocked === 0n || rawLocked === '0') {
    return 'busy';
  }
  return 'error';
}

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new ServiceUnavailableException(timeoutMessage));
        }, timeoutMs);
        timeoutHandle.unref();
      }),
    ]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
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
    const lockPool = await this.tryResolveDedicatedLockPool();
    if (lockPool) {
      return this.withDedicatedConnectionLock(
        lockPool,
        namespace,
        trimmedKey,
        duplicateMessage,
        busyMessage,
        txTimeoutMs,
        fn,
      );
    }

    // 离线单测 / E2E 中注入的是简化 mock PrismaService（无独立锁池）时走事务回退路径
    return this.withTransactionFallbackLock(
      namespace,
      trimmedKey,
      duplicateMessage,
      busyMessage,
      txTimeoutMs,
      fn,
    );
  }

  private async tryResolveDedicatedLockPool(): Promise<AdvisoryLockPool | null> {
    const maybeProvider = this.prisma as Partial<{
      getAdvisoryLockPool: () => Promise<AdvisoryLockPool>;
    }>;
    if (typeof maybeProvider.getAdvisoryLockPool !== 'function') {
      return null;
    }
    return maybeProvider.getAdvisoryLockPool();
  }

  private async withDedicatedConnectionLock<T>(
    lockPool: AdvisoryLockPool,
    namespace: string,
    trimmedKey: string,
    duplicateMessage: string,
    busyMessage: string,
    txTimeoutMs: number,
    fn: () => Promise<T>,
  ): Promise<T> {
    const fallbackLogKey = buildAdvisoryLockKey(namespace, trimmedKey);
    const acquireTimeoutMs = Math.max(
      1,
      Math.min(txTimeoutMs, ADVISORY_LOCK_ACQUIRE_TIMEOUT_MS),
    );

    const conn = await this.acquireConnectionWithTimeout(
      lockPool,
      acquireTimeoutMs,
      fallbackLogKey,
    );
    let lockAcquired = false;
    let resolvedLockKey = fallbackLogKey;
    let mustDestroyConnection = false;

    try {
      const getLockPromise = conn.query<
        Array<{ locked: RawLockResult; lockKey?: string | null }>
      >(GET_LOCK_SQL, [
        namespace,
        trimmedKey,
        ADVISORY_LOCK_WAIT_SECONDS,
        namespace,
        trimmedKey,
      ]);
      // 防止超时后原 Promise 延迟 reject 触发 unhandledRejection
      getLockPromise.catch(() => undefined);

      const lockRows = await runWithTimeout(
        getLockPromise,
        acquireTimeoutMs,
        '获取分布式锁超时，请稍后重试',
      );

      const rawLocked = lockRows[0]?.locked;
      const lockState = classifyGetLockResult(rawLocked);
      if (lockState === 'busy') {
        throw new ConflictException(busyMessage);
      }
      if (lockState === 'error') {
        mustDestroyConnection = true;
        this.logger.error(
          `Unexpected GET_LOCK result (${String(rawLocked)}) for ${fallbackLogKey}; destroying lock connection`,
        );
        throw new ServiceUnavailableException('分布式锁服务异常，请稍后重试');
      }

      lockAcquired = true;
      if (
        typeof lockRows[0]?.lockKey === 'string' &&
        lockRows[0].lockKey.length > 0
      ) {
        resolvedLockKey = lockRows[0].lockKey;
      }

      try {
        // 业务写操作由各调用方受控的数据库事务（NESTED_LOCKED_TX_OPTIONS）限流与超时，
        // 绝不在外部用 Promise.race 提前释放锁，确保写操作提交或回滚结束后才释放命名锁
        return await fn();
      } catch (error) {
        if (isPrismaUniqueError(error)) {
          throw new ConflictException(duplicateMessage);
        }
        throw error;
      }
    } catch (error) {
      if (!lockAcquired && !(error instanceof ConflictException)) {
        // GET_LOCK 查询超时、返回 NULL 或网络异常时锁状态未知，强制销毁连接避免归还持锁会话
        mustDestroyConnection = true;
      }
      throw error;
    } finally {
      if (lockAcquired) {
        const released = await this.releaseLockWithTimeout(
          conn,
          resolvedLockKey,
        );
        if (!released) {
          mustDestroyConnection = true;
        }
      }

      if (mustDestroyConnection) {
        this.safeDestroyConnection(conn, resolvedLockKey);
      } else {
        try {
          await conn.release();
        } catch (releaseConnError) {
          this.logger.error(
            `Failed to return lock connection for ${resolvedLockKey}, destroying connection: ${
              releaseConnError instanceof Error
                ? releaseConnError.message
                : String(releaseConnError)
            }`,
          );
          this.safeDestroyConnection(conn, resolvedLockKey);
        }
      }
    }
  }

  private async acquireConnectionWithTimeout(
    lockPool: AdvisoryLockPool,
    timeoutMs: number,
    lockKeyForLog: string,
  ): Promise<AdvisoryLockConnection> {
    let timedOut = false;
    const connPromise = lockPool.getConnection();
    connPromise.then(
      (lateConn) => {
        if (timedOut) {
          this.safeDestroyConnection(lateConn, lockKeyForLog);
        }
      },
      () => undefined,
    );

    try {
      return await runWithTimeout(
        connPromise,
        timeoutMs,
        '获取分布式锁连接超时，请稍后重试',
      );
    } catch (error) {
      timedOut = true;
      throw error;
    }
  }

  private safeDestroyConnection(
    conn: AdvisoryLockConnection,
    lockKey: string,
  ): void {
    try {
      conn.destroy();
    } catch (destroyError) {
      this.logger.error(
        `Failed to destroy lock connection for ${lockKey}: ${
          destroyError instanceof Error
            ? destroyError.message
            : String(destroyError)
        }`,
      );
    }
  }

  private async releaseLockWithTimeout(
    conn: AdvisoryLockConnection,
    lockKey: string,
  ): Promise<boolean> {
    try {
      const releasePromise = conn.query<Array<{ released: RawLockResult }>>(
        RELEASE_LOCK_SQL,
        [lockKey],
      );
      releasePromise.catch(() => undefined);

      const rows = await runWithTimeout(
        releasePromise,
        ADVISORY_LOCK_RELEASE_TIMEOUT_MS,
        `RELEASE_LOCK timed out after ${ADVISORY_LOCK_RELEASE_TIMEOUT_MS}ms`,
      );

      if (isMySqlLockSuccess(rows[0]?.released)) {
        return true;
      }
      this.logger.error(
        `Unexpected RELEASE_LOCK result (${String(rows[0]?.released)}) for ${lockKey}; destroying lock connection`,
      );
      return false;
    } catch (releaseError) {
      this.logger.error(
        `Failed to release MySQL advisory lock ${lockKey}, destroying lock connection: ${
          releaseError instanceof Error
            ? releaseError.message
            : String(releaseError)
        }`,
      );
      return false;
    }
  }

  private async withTransactionFallbackLock<T>(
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
          const lockRows = await lockTx.$queryRaw<
            Array<{
              locked: RawLockResult;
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
          const rawLocked = lockRows[0]?.locked;
          const lockState = classifyGetLockResult(rawLocked);
          if (lockState === 'busy') {
            throw new ConflictException(busyMessage);
          }
          if (lockState === 'error') {
            this.logger.error(
              `Unexpected GET_LOCK result (${String(rawLocked)}) for ${fallbackLogKey}`,
            );
            throw new ServiceUnavailableException(
              '分布式锁服务异常，请稍后重试',
            );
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
                `Failed to release MySQL advisory lock ${resolvedLockKey}: ${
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
