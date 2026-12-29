import { Injectable, Optional } from '@nestjs/common';
import {
  AdvisoryLockService,
  buildAdvisoryLockKey,
  isPrismaUniqueError,
  normalizeLockKey,
} from '../prisma/advisory-lock.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const ACCOUNT_LOCK_NAMESPACE = 'auth:reg:';
const ACCOUNT_LOCK_TX_TIMEOUT_MS = 10_000;

export { isPrismaUniqueError };

export function normalizeAccountForLock(account: string): string {
  return normalizeLockKey(account);
}

export function buildAccountLockKey(account: string): string {
  return buildAdvisoryLockKey(ACCOUNT_LOCK_NAMESPACE, account);
}

@Injectable()
export class AccountLockService {
  private readonly advisoryLock: AdvisoryLockService;

  constructor(
    prisma: PrismaService,
    @Optional() advisoryLock?: AdvisoryLockService,
  ) {
    this.advisoryLock = advisoryLock ?? new AdvisoryLockService(prisma);
  }

  withAccountLock<T>(account: string, fn: () => Promise<T>): Promise<T> {
    return this.advisoryLock.withLock(
      {
        namespace: ACCOUNT_LOCK_NAMESPACE,
        key: account,
        duplicateMessage: '账号已存在',
        busyMessage: '账号操作请求处理中，请稍后重试',
        txTimeoutMs: ACCOUNT_LOCK_TX_TIMEOUT_MS,
      },
      fn,
    );
  }
}
