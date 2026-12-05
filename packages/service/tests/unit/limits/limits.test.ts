/**
 * Rate limits and the daily token budget must keep working when Redis is down (redis = null
 * here), and the budget must count input + output tokens.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { checkUserRateLimit, checkIpRateLimit } from "../../../src/limits/rateLimit.js";
import {
  reserveBudget,
  debitActualUsage,
  releaseReservation,
  BudgetExhaustedError,
  TURN_RESERVATION_TOKENS,
} from "../../../src/limits/budget.js";
import { memIncrBy, memReset } from "../../../src/limits/memoryCounter.js";

const fakeChat = { usageCounter: { upsert: async () => ({}) } } as never;

beforeEach(() => memReset());

describe("rate limits without Redis", () => {
  test("a user is stopped after 30 requests in a minute", async () => {
    let allowed = 0;
    for (let i = 0; i < 40; i++) if ((await checkUserRateLimit(null, 501)).allowed) allowed++;
    expect(allowed).toBe(30);
  });

  test("the fallback is reported as the in-memory counter", async () => {
    expect((await checkIpRateLimit(null, "10.0.0.1")).backend).toBe("memory");
  });

  test("users are counted separately", async () => {
    for (let i = 0; i < 30; i++) await checkUserRateLimit(null, 502);
    expect((await checkUserRateLimit(null, 503)).allowed).toBe(true);
  });

  test("a Redis error also falls back instead of allowing everything", async () => {
    const broken = { incr: async () => { throw new Error("ECONNREFUSED"); } } as never;
    let allowed = 0;
    for (let i = 0; i < 35; i++) if ((await checkUserRateLimit(broken, 504)).allowed) allowed++;
    expect(allowed).toBe(30);
  });
});

describe("daily token budget without Redis", () => {
  test("reservations are refused once the budget would be exceeded", async () => {
    const budget = TURN_RESERVATION_TOKENS * 2;
    await reserveBudget(null, 601, budget);
    await reserveBudget(null, 601, budget);
    await expect(reserveBudget(null, 601, budget)).rejects.toBeInstanceOf(BudgetExhaustedError);
  });

  test("input AND output tokens are charged, replacing the reservation", async () => {
    const r = await reserveBudget(null, 602, 1_000_000);
    await debitActualUsage(null, fakeChat, 602, r, { tokensIn: 10_000, tokensOut: 150, costMicros: 0n });
    // Reading the running total: adding 0 returns it.
    expect(memIncrBy(r.reservationKey, 0, 60)).toBe(10_150);
  });

  test("a turn that never reached the model gives its reservation back", async () => {
    const r = await reserveBudget(null, 603, 1_000_000);
    await releaseReservation(null, r);
    expect(memIncrBy(r.reservationKey, 0, 60)).toBe(0);
  });

  test("a large real usage can push the user over for the next turn", async () => {
    const budget = 50_000;
    const r = await reserveBudget(null, 604, budget);
    await debitActualUsage(null, fakeChat, 604, r, { tokensIn: 45_000, tokensOut: 500, costMicros: 0n });
    await expect(reserveBudget(null, 604, budget)).rejects.toBeInstanceOf(BudgetExhaustedError);
  });
});
