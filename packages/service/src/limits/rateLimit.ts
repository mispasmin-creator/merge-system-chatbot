/**
 * Sliding-window rate limits (CLAUDE.md §11): per-IP 60/min, per-user 30/min and 300/hr.
 *
 * Redis is the shared counter. If Redis is unreachable the limits fall back to an in-process
 * counter (limits/memoryCounter.ts) instead of switching off: the service stays available
 * (failing closed would turn a Redis outage into a full outage) but a single user still can't
 * send unlimited requests and run up OpenAI cost while Redis is down.
 */
import type Redis from "ioredis";
import { memIncrBy } from "./memoryCounter.js";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  windowSeconds: number;
  /** Which counter decided: "redis" normally, "memory" during a Redis outage. */
  backend: "redis" | "memory";
}

async function checkWindow(
  redis: Redis | null,
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  let count: number;
  let backend: RateLimitResult["backend"] = "redis";
  try {
    if (!redis) throw new Error("no redis");
    count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
  } catch {
    backend = "memory";
    count = memIncrBy(key, 1, windowSeconds);
  }
  return { allowed: count <= limit, remaining: Math.max(0, limit - count), limit, windowSeconds, backend };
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
