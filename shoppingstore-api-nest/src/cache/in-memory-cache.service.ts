import type { CacheService } from './cache.interface.js';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;

export class InMemoryCacheService implements CacheService {
  private readonly store = new Map<string, MemoryEntry>();

  constructor(
    private readonly nowFn: () => number = () => Date.now(),
    private readonly maxEntries: number = DEFAULT_MAX_ENTRIES,
  ) {}

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) {
      return null;
    }
    if (this.nowFn() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      this.store.delete(key);
      return;
    }
    if (!this.store.has(key) && this.store.size >= this.maxEntries) {
      this.evictIfNeeded();
    }
    this.store.set(key, {
      value,
      expiresAt: this.nowFn() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async delMany(keys: string[]): Promise<void> {
    for (const key of keys) {
      this.store.delete(key);
    }
  }

  isEnabled(): boolean {
    return true;
  }

  /** 仅测试使用 */
  clear(): void {
    this.store.clear();
  }

  /** 仅测试使用 */
  size(): number {
    return this.store.size;
  }

  /** 仅测试使用 */
  hasRawKey(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) {
      return false;
    }
    if (this.nowFn() >= entry.expiresAt) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  private evictIfNeeded(): void {
    const now = this.nowFn();
    for (const [k, entry] of this.store.entries()) {
      if (now >= entry.expiresAt) {
        this.store.delete(k);
      }
    }
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.store.delete(oldestKey);
    }
  }
}

export class NoopCacheService implements CacheService {
  async get(): Promise<string | null> {
    return null;
  }

  async set(): Promise<void> {
    // noop
  }

  async del(): Promise<void> {
    // noop
  }

  async delMany(): Promise<void> {
    // noop
  }

  isEnabled(): boolean {
    return false;
  }
}
