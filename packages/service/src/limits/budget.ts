/**
 * Per-user daily token budget (CLAUDE.md §11): "checked BEFORE the call with
 * a reservation for the max completion so a burst can't overrun, debited
 * after." Backed by Redis for the fast pre-check (a request every few
 * seconds must not round-trip to Postgres each time) and the chat DB's
 * UsageCounter for the durable ledger — Redis is a cache of that ledger, not
 * the source of truth, so a Redis flush doesn't erase billing history.
 *
 * Day boundary is IST (Asia/Kolkata), matching the backend's daily snapshot
 * cron convention (server.js's node-cron job) — a user's "today" should mean
 * the same day the rest of the app uses.
 */
import type Redis from "ioredis";
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";

export class BudgetExhaustedError extends Error {
  constructor(loginId: number, day: string) {
    super(`Daily token budget exhausted for user ${loginId} on ${day}.`);
    this.name = "BudgetExhaustedError";
  }
}

export function currentIstDay(): string {
  // en-CA gives YYYY-MM-DD directly, avoiding a manual offset calculation.
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/**
 * Reserves `estimatedMaxTokens` against the daily budget. Throws
 * BudgetExhaustedError if the reservation would exceed the cap. Call
 * debitActualUsage() after the LLM call completes to correct the reservation
 * down to the real usage (the reservation is pessimistic — it assumes the
 * full max_completion_tokens will be used).
 */
export async function reserveBudget(
  redis: Redis | null,
  loginId: number,
  dailyBudget: number,
  estimatedMaxTokens: number
): Promise<{ day: string; reservationKey: string }> {
  const day = currentIstDay();
  const key = `budget:${loginId}:${day}`;

  if (!redis) {
    // No Redis — fall through without pre-checking; the chat DB ledger still
    // records real usage via debitActualUsage, just without the burst guard.
    return { day, reservationKey: key };
  }

  const newTotal = await redis.incrby(key, estimatedMaxTokens);
  if (newTotal === estimatedMaxTokens) {
    await redis.expire(key, 60 * 60 * 30); // 30h, comfortably past IST midnight rollover
  }
  if (newTotal > dailyBudget) {
    await redis.decrby(key, estimatedMaxTokens); // release the reservation before throwing
    throw new BudgetExhaustedError(loginId, day);
  }

  return { day, reservationKey: key };
}

/**
 * Corrects a reservation down to actual usage (real usage is almost always
 * less than the reserved max_completion_tokens) and persists the durable
 * ledger row in the chat DB.
 */
export async function debitActualUsage(
  redis: Redis | null,
  chat: ChatClient,
  loginId: number,
  day: string,
  reservationKey: string,
  estimatedMaxTokens: number,
  actual: { tokensIn: number; tokensOut: number; costMicros: bigint }
): Promise<void> {
  if (redis) {
    const overReservation = estimatedMaxTokens - actual.tokensOut;
    if (overReservation > 0) {
      await redis.decrby(reservationKey, overReservation);
    }
  }

  await chat.usageCounter.upsert({
    where: { loginId_day: { loginId, day } },
    create: {
      loginId,
      day,
      requests: 1,
      tokensIn: actual.tokensIn,
      tokensOut: actual.tokensOut,
      costMicros: actual.costMicros,
    },
    update: {
      requests: { increment: 1 },
      tokensIn: { increment: actual.tokensIn },
      tokensOut: { increment: actual.tokensOut },
      costMicros: { increment: actual.costMicros },
    },
  });
}
