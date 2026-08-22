/**
 * Redis-backed sliding-window rate limits (CLAUDE.md §11): per-IP 60/min,
 * per-user 30/min and 300/hr. Fails OPEN if Redis is unreachable (a rate
 * limiter that fails closed turns a Redis outage into a full service outage,
 * which is a worse failure mode than a temporarily unlimited request rate) —
 * this is the one place in the service where "fail open" is the correct
 * choice, unlike every scope/firm-scoping decision, which fails closed.
 */
import type Redis from "ioredis";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  windowSeconds: number;
}

async function checkWindow(
  redis: Redis | null,
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  if (!redis) {
    return { allowed: true, remaining: limit, limit, windowSeconds };
  }
  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, windowSeconds);
    }
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      limit,
      windowSeconds,
    };
  } catch {
    // Redis unreachable — fail open (see module doc comment).
    return { allowed: true, remaining: limit, limit, windowSeconds };
  }
}

export async function checkIpRateLimit(redis: Redis | null, ip: string): Promise<RateLimitResult> {
  const minuteBucket = Math.floor(Date.now() / 60_000);
  return checkWindow(redis, `rl:ip:${ip}:${minuteBucket}`, 60, 60);
}

export async function checkUserRateLimit(redis: Redis | null, loginId: number): Promise<RateLimitResult> {
  const minuteBucket = Math.floor(Date.now() / 60_000);
  const perMinute = await checkWindow(redis, `rl:user:${loginId}:min:${minuteBucket}`, 30, 60);
  if (!perMinute.allowed) return perMinute;

  const hourBucket = Math.floor(Date.now() / 3_600_000);
  return checkWindow(redis, `rl:user:${loginId}:hr:${hourBucket}`, 300, 3600);
}
