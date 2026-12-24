/**
 * Shows and resets one user's daily token budget counter in Redis (today, India time).
 * For testing and for support ("I can't ask any more questions today"):
 *   bun --env-file=.env scripts/reset-budget.ts <login id>          # show and reset
 *   bun --env-file=.env scripts/reset-budget.ts <login id> --show   # show only
 * The durable usage record (chat DB table usage_counters) is not changed.
 */
import { createRequire } from "node:module";

// Resolved from the service package, wherever bun installed it.
const { Redis } = createRequire(new URL("../packages/service/package.json", import.meta.url))("ioredis");

const id = Number(process.argv[2]);
const showOnly = process.argv.includes("--show");
if (!Number.isInteger(id) || id <= 0) {
  console.error("Usage: bun --env-file=.env scripts/reset-budget.ts <login id> [--show]");
  process.exit(2);
}

const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const key = `budget:${id}:${day}`;
const budget = Number(process.env.DAILY_TOKEN_BUDGET_PER_USER ?? 600_000);
const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 1, lazyConnect: true });

try {
  await redis.connect();
} catch {
  console.error("Cannot reach Redis. Is it running? (docker start redis)");
  process.exit(1);
}
const used = Number((await redis.get(key)) ?? 0);
console.log(`Login ${id}, ${day}: ${used.toLocaleString("en-IN")} of ${budget.toLocaleString("en-IN")} tokens used.`);
if (!showOnly) {
  await redis.del(key);
  console.log("Reset to 0. The user can ask questions again.");
}
await redis.quit();
