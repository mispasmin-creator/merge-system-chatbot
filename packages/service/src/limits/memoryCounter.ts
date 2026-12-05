/**
 * In-process fallback for the Redis counters (rate limits, daily token budget). Used only while
 * Redis is unreachable, so an outage no longer means "no limits at all". It is per process: with
 * several service replicas each one counts separately, which is looser than Redis but still
 * bounded. Expired keys are swept lazily.
 */
interface Entry {
  value: number;
  expiresAt: number;
}

const store = new Map<string, Entry>();
const MAX_KEYS = 50_000;

function sweep(now: number): void {
  for (const [k, e] of store) if (e.expiresAt <= now) store.delete(k);
}

/** Adds `by` (may be negative) to `key`, creating it with `ttlSeconds` if absent. Returns the new value. */
export function memIncrBy(key: string, by: number, ttlSeconds: number, now = Date.now()): number {
  let entry = store.get(key);
  if (!entry || entry.expiresAt <= now) {
    if (store.size >= MAX_KEYS) sweep(now);
    entry = { value: 0, expiresAt: now + ttlSeconds * 1000 };
    store.set(key, entry);
  }
  entry.value += by;
  return entry.value;
}

/** Test helper. */
export function memReset(): void {
  store.clear();
}
