import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export interface RequestContextStore {
  requestId: string;
  userId?: number;
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export const requestContextStorage =
  new AsyncLocalStorage<RequestContextStore>();

export function sanitizeRequestId(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = candidate?.trim();
  if (trimmed && REQUEST_ID_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return randomUUID();
}

export function runWithRequestContext<T>(
  store: RequestContextStore,
  callback: () => T,
): T {
  return requestContextStorage.run(store, callback);
}

export function getRequestContext(): RequestContextStore | undefined {
  return requestContextStorage.getStore();
}

export function getRequestId(): string | undefined {
  return requestContextStorage.getStore()?.requestId;
}

export function setRequestUserId(userId: number): void {
  const store = requestContextStorage.getStore();
  if (store) {
    store.userId = userId;
  }
}
