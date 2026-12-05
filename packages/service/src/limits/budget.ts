/**
 * Per-user daily token budget (CLAUDE.md §11): checked BEFORE the call with a reservation so a
 * burst can't overrun, corrected to the real usage after.
 *
 * What counts: input + output tokens. Input dominates — measured on 205 real answers (dev ERP,
 * 2026-12-05): ~10,600 input vs ~150 output tokens per answer on average, 90th percentile
 * ~16,500 input. Counting output only (the previous behaviour) made a 200,000 budget worth
 * ~1,300 questions a day, i.e. no limit at all.
 *
 * Redis holds the fast running total; the chat DB's UsageCounter is the durable ledger. If Redis
 * is unreachable the running total falls back to an in-process counter (limits/memoryCounter.ts)
 * rather than the budget being skipped.
 *
 * Day boundary is IST (Asia/Kolkata), matching the backend's daily snapshot convention.
 */
import type Redis from "ioredis";
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";
import { memIncrBy } from "./memoryCounter.js";

/** Reserved per turn before the model runs: roughly the 90th-percentile total tokens of one answer. */
export const TURN_RESERVATION_TOKENS = 20_000;
const DAY_TTL_SECONDS = 26 * 60 * 60;

export class BudgetExhaustedError extends Error {
  constructor(loginId: number, day: string) {
    super(`Daily token budget exhausted for user ${loginId} on ${day}.`);
    this.name = "BudgetExhaustedError";
  }
}

export interface BudgetReservation {
  day: string;
  reservationKey: string;
  reserved: number;
  backend: "redis" | "memory";
}

export function currentIstDay(): string {
  // en-CA gives YYYY-MM-DD directly, avoiding a manual offset calculation.
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

async function incrBy(redis: Redis | null, key: string, by: number): Promise<{ total: number; backend: BudgetReservation["backend"] }> {
  try {
    if (!redis) throw new Error("no redis");
    const total = await redis.incrby(key, by);
    if (total === by) await redis.expire(key, DAY_TTL_SECONDS);
    return { total, backend: "redis" };
  } catch {
    return { total: memIncrBy(key, by, DAY_TTL_SECONDS), backend: "memory" };
  }
}

/**
 * Reserves `reserve` tokens against today's budget. Throws BudgetExhaustedError (and releases the
 * reservation) if that would exceed `dailyBudget`.
 */
export async function reserveBudget(
  redis: Redis | null,
  loginId: number,
  dailyBudget: number,
  reserve: number = TURN_RESERVATION_TOKENS
): Promise<BudgetReservation> {
  const day = currentIstDay();
  const key = `budget:${loginId}:${day}`;
  const { total, backend } = await incrBy(redis, key, reserve);
  if (total > dailyBudget) {
    await adjust(redis, backend, key, -reserve);
    throw new BudgetExhaustedError(loginId, day);
  }
  return { day, reservationKey: key, reserved: reserve, backend };
}

async function adjust(redis: Redis | null, backend: BudgetReservation["backend"], key: string, by: number): Promise<void> {
  if (by === 0) return;
  if (backend === "redis" && redis) {
    try {
      await redis.incrby(key, by);
      return;
    } catch {
      /* fall through to memory */
    }
  }
  memIncrBy(key, by, DAY_TTL_SECONDS);
}

/**
 * Replaces the reservation with the real usage (input + output tokens) in the running total and
 * records the turn in the durable ledger.
 */
export async function debitActualUsage(
  redis: Redis | null,
  chat: ChatClient,
  loginId: number,
  reservation: BudgetReservation,
  actual: { tokensIn: number; tokensOut: number; costMicros: bigint }
): Promise<void> {
  await adjust(redis, reservation.backend, reservation.reservationKey, actual.tokensIn + actual.tokensOut - reservation.reserved);

  await chat.usageCounter.upsert({
    where: { loginId_day: { loginId, day: reservation.day } },
    create: {
      loginId,
      day: reservation.day,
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

/** Gives a reservation back when the turn ends without calling the model (refusal, error). */
export async function releaseReservation(redis: Redis | null, reservation: BudgetReservation): Promise<void> {
  await adjust(redis, reservation.backend, reservation.reservationKey, -reservation.reserved);
}
