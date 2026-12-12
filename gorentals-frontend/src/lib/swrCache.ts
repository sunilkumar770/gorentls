export const DEFAULT_TTL_MS = 45_000;

interface CacheEntry {
  data: unknown;
  ts: number;
}

const cache = new Map<string, CacheEntry>();

/**
 * Retrieve a user-scoped entry from the in-memory SWR cache.
 * Returns null if missing or older than 5 * ttlMs.
 */
export function getSwrCache<T>(
  key: string,
  ttlMs = DEFAULT_TTL_MS
): { data: T; isFresh: boolean } | null {
  const entry = cache.get(key);
  if (!entry) return null;

  const age = Date.now() - entry.ts;
  if (age > 5 * ttlMs) {
    cache.delete(key);
    return null;
  }

  return {
    data: entry.data as T,
    isFresh: age < ttlMs,
  };
}

/**
 * Store or update a user-scoped entry in the in-memory SWR cache.
 */
export function setSwrCache<T>(key: string, data: T): void {
  cache.set(key, {
    data,
    ts: Date.now(),
  });
}

/**
 * Invalidate cache entries matching an optional key prefix (or all entries if omitted).
 */
export function invalidateSwrCache(prefix?: string): void {
  if (!prefix) {
    cache.clear();
    return;
  }

  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
    }
  }
}
