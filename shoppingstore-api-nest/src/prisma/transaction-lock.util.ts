import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from './prisma.service.js';

export type AnchorLockTable = 'user_info' | 'role_info' | 'permission_info';

// timeout 严格小于主连接池 socketTimeout(10s)，确保锁等待超时由 Prisma 抛出 P2028 而非驱动层断连
export const UNIQUE_WRITE_TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 2_000,
  timeout: 8_000,
} as const;

const EMPTY_TABLE_FALLBACK_MAX_ATTEMPTS = 3;

class EmptyTableAnchorError extends Error {
  constructor(table: AnchorLockTable) {
    super(`Table ${table} has no anchor row for ReadCommitted row locking`);
  }
}

export function isPrismaUniqueError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function readMysqlErrorCode(error: unknown): number | string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const obj = error as Record<string, unknown>;
  if (typeof obj.errno === 'number' || typeof obj.errno === 'string') {
    return obj.errno;
  }
  const meta = obj.meta as Record<string, unknown> | undefined;
  const adapterErr = meta?.driverAdapterError as
    | Record<string, unknown>
    | undefined;
  const cause = adapterErr?.cause as Record<string, unknown> | undefined;
  if (
    typeof cause?.originalCode === 'number' ||
    typeof cause?.originalCode === 'string'
  ) {
    return cause.originalCode;
  }
  if (typeof cause?.code === 'number' || typeof cause?.code === 'string') {
    return cause.code;
  }
  return undefined;
}

export function isInnoDbLockWaitTimeoutError(error: unknown): boolean {
  const mysqlCode = readMysqlErrorCode(error);
  if (mysqlCode === 1205 || mysqlCode === '1205') {
    return true;
  }
  if (error instanceof Error) {
    return /lock wait timeout exceeded|ER_LOCK_WAIT_TIMEOUT/i.test(
      error.message,
    );
  }
  return false;
}

export function isInnoDbDeadlockError(error: unknown): boolean {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2034'
  ) {
    return true;
  }
  const mysqlCode = readMysqlErrorCode(error);
  if (mysqlCode === 1213 || mysqlCode === '1213') {
    return true;
  }
  if (error instanceof Error) {
    return /deadlock found when trying to get lock|ER_LOCK_DEADLOCK/i.test(
      error.message,
    );
  }
  return false;
}

export function isPrismaTransactionTimeoutError(error: unknown): boolean {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ((error as { code?: unknown }).code === 'P2028' ||
      (error as { code?: unknown }).code === 'P2024')
  ) {
    return true;
  }
  if (error instanceof Error) {
    return /transaction already closed|transaction.*expired|P2028|P2024|Timed out fetching/i.test(
      error.message,
    );
  }
  return false;
}

export function isDriverConnectionTimeoutError(error: unknown): boolean {
  const mysqlCode = readMysqlErrorCode(error);
  if (
    mysqlCode === 2013 ||
    mysqlCode === '2013' ||
    mysqlCode === 2006 ||
    mysqlCode === '2006'
  ) {
    return true;
  }
  if (error instanceof Error) {
    return /socket timeout|Timed out fetching|ECONNRESET|ETIMEDOUT|PROTOCOL_CONNECTION_LOST/i.test(
      error.message,
    );
  }
  return false;
}

export function isTransactionBusyError(error: unknown): boolean {
  return (
    isInnoDbLockWaitTimeoutError(error) ||
    isInnoDbDeadlockError(error) ||
    isPrismaTransactionTimeoutError(error) ||
    isDriverConnectionTimeoutError(error)
  );
}

export function mapUniqueWriteError(
  error: unknown,
  duplicateMessage: string,
  busyMessage: string,
): never {
  if (isPrismaUniqueError(error)) {
    throw new ConflictException(duplicateMessage);
  }
  if (isTransactionBusyError(error)) {
    throw new ConflictException(busyMessage);
  }
  throw error;
}

export function lockTableAnchorRow(
  tx: Prisma.TransactionClient,
  table: AnchorLockTable,
): Promise<Array<{ id: number | bigint }>> {
  switch (table) {
    case 'user_info':
      return tx.$queryRaw<Array<{ id: number | bigint }>>`
        SELECT id
        FROM user_info
        ORDER BY id ASC
        LIMIT 1
        FOR UPDATE
      `;
    case 'role_info':
      return tx.$queryRaw<Array<{ id: number | bigint }>>`
        SELECT id
        FROM role_info
        ORDER BY id ASC
        LIMIT 1
        FOR UPDATE
      `;
    case 'permission_info':
      return tx.$queryRaw<Array<{ id: number | bigint }>>`
        SELECT id
        FROM permission_info
        ORDER BY id ASC
        LIMIT 1
        FOR UPDATE
      `;
  }
}

export interface AnchorRowLockOptions {
  table: AnchorLockTable;
  duplicateMessage: string;
  busyMessage: string;
  timeoutMs?: number;
}

/**
 * 在单一数据库会话与同一 InnoDB 事务内完成唯一性互斥锁 + 判重 + 写入：
 * - 正常非空表走 ReadCommitted + 主键最小 id 锚点行 FOR UPDATE（O(1) 主键定位，不按 is_del 过滤，
 *   业务表仅做软删且主键自增，MIN(id) 行稳定存在）；
 * - 锁与写事务绑定在同一连接会话：连接意外断开时 MySQL 自动回滚事务并释放行锁，
 *   从物理上杜绝「锁断开但业务事务仍提交重复数据」及会话级命名锁泄漏；
 * - 极端空表（0 行）场景自动回退 RepeatableRead 间隙锁并最多重试 3 次 P2034/1213 死锁。
 */
export async function withAnchorRowLockedTransaction<T>(
  prisma: PrismaService,
  options: AnchorRowLockOptions,
  fn: (tx: Prisma.TransactionClient, anchorId: number | null) => Promise<T>,
): Promise<T> {
  const timeout = options.timeoutMs ?? UNIQUE_WRITE_TX_OPTIONS.timeout;

  try {
    return await prisma.$transaction(
      async (tx) => {
        const anchorRows = await lockTableAnchorRow(tx, options.table);
        if (anchorRows.length === 0) {
          throw new EmptyTableAnchorError(options.table);
        }
        return fn(tx, Number(anchorRows[0].id));
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: UNIQUE_WRITE_TX_OPTIONS.maxWait,
        timeout,
      },
    );
  } catch (error) {
    if (!(error instanceof EmptyTableAnchorError)) {
      mapUniqueWriteError(error, options.duplicateMessage, options.busyMessage);
    }
  }

  for (
    let attempt = 1;
    attempt <= EMPTY_TABLE_FALLBACK_MAX_ATTEMPTS;
    attempt += 1
  ) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const anchorRows = await lockTableAnchorRow(tx, options.table);
          return fn(
            tx,
            anchorRows.length > 0 ? Number(anchorRows[0].id) : null,
          );
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
          maxWait: UNIQUE_WRITE_TX_OPTIONS.maxWait,
          timeout,
        },
      );
    } catch (error) {
      if (isInnoDbDeadlockError(error)) {
        if (attempt < EMPTY_TABLE_FALLBACK_MAX_ATTEMPTS) {
          continue;
        }
        throw new ConflictException(options.busyMessage);
      }
      mapUniqueWriteError(error, options.duplicateMessage, options.busyMessage);
    }
  }

  throw new ConflictException(options.busyMessage);
}
