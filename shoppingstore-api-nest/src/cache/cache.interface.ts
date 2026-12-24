export const CACHE_SERVICE = Symbol('CACHE_SERVICE');
export const CACHE_CONFIG = Symbol('CACHE_CONFIG');

export interface CacheService {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  delMany(keys: string[]): Promise<void>;
  isEnabled(): boolean;
}
