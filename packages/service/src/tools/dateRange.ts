/**
 * Date-range support for the generic aggregate tools (count_where, sum_where,
 * top_n, list_entities). Business questions are full of "last month" / "this
 * quarter"; the model must NOT do calendar maths itself (it does not reliably
 * know today's date), so it passes a named `period` and the server resolves the
 * exact boundaries here, in India time (IST, UTC+05:30, no DST).
 *
 * The column filtered is always the entity's allow-listed `dateColumn` — the
 * model can never name a column — and values are Date objects, never strings
 * from the model, so this adds no injection surface.
 */
import { z } from "zod";
import { optionalNullable } from "./openAiSafeTypes.js";
import type { EntityConfig } from "./entityAllowlist.js";

export const PERIODS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_quarter",
  "last_quarter",
  "this_year",
  "last_year",
  "last_7_days",
  "last_30_days",
  "last_90_days",
] as const;
export type Period = (typeof PERIODS)[number];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Spread into a tool's z.object({...}). All three fields are optional. */
export const DateRangeFields = {
  period: optionalNullable(z.enum(PERIODS)).describe(
    "Named time window, resolved by the server in India time. Use this for 'last month', 'this quarter', etc. instead of computing dates."
  ),
  dateFrom: optionalNullable(z.string()).describe(
    "Explicit start date YYYY-MM-DD (inclusive). Only if no named period fits."
  ),
  dateTo: optionalNullable(z.string()).describe(
    "Explicit end date YYYY-MM-DD (inclusive). Only if no named period fits."
  ),
};

export interface DateRangeArgs {
  period?: Period;
  dateFrom?: string;
  dateTo?: string;
}

export interface ResolvedRange {
  /** Inclusive start instant (UTC). */
  from: Date;
  /** Exclusive end instant (UTC). */
  to: Date;
  /** Inclusive IST dates, returned in tool results so dates in the answer are grounded. */
  label: { from: string; to: string };
}

/** Midnight IST of the given calendar date, as a UTC instant. Month overflow rolls over correctly. */
function istMidnight(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d) - IST_OFFSET_MS);
}

function istParts(now: Date): { y: number; m: number; d: number; dow: number } {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth(),
    d: shifted.getUTCDate(),
    dow: shifted.getUTCDay(),
  };
}

function isoIst(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Today's calendar date in India time, YYYY-MM-DD. Given to the model each turn so it knows the year. */
export function todayIst(now: Date = new Date()): string {
  return isoIst(now);
}

function build(from: Date, toExclusive: Date): ResolvedRange {
  return {
    from,
    to: toExclusive,
    label: { from: isoIst(from), to: isoIst(new Date(toExclusive.getTime() - 1)) },
  };
}

export function resolvePeriod(period: Period, now: Date): ResolvedRange {
  const { y, m, d, dow } = istParts(now);
  const today = istMidnight(y, m, d);
  const mondayOffset = (dow + 6) % 7; // weeks start on Monday
  const q = Math.floor(m / 3);

  switch (period) {
    case "today":
      return build(today, new Date(today.getTime() + DAY_MS));
    case "yesterday":
      return build(new Date(today.getTime() - DAY_MS), today);
    case "this_week": {
      const start = new Date(today.getTime() - mondayOffset * DAY_MS);
      return build(start, new Date(start.getTime() + 7 * DAY_MS));
    }
    case "last_week": {
      const thisStart = new Date(today.getTime() - mondayOffset * DAY_MS);
      return build(new Date(thisStart.getTime() - 7 * DAY_MS), thisStart);
    }
    case "this_month":
      return build(istMidnight(y, m, 1), istMidnight(y, m + 1, 1));
    case "last_month":
      return build(istMidnight(y, m - 1, 1), istMidnight(y, m, 1));
    case "this_quarter":
      return build(istMidnight(y, q * 3, 1), istMidnight(y, q * 3 + 3, 1));
    case "last_quarter":
      return build(istMidnight(y, q * 3 - 3, 1), istMidnight(y, q * 3, 1));
    case "this_year":
      return build(istMidnight(y, 0, 1), istMidnight(y + 1, 0, 1));
    case "last_year":
      return build(istMidnight(y - 1, 0, 1), istMidnight(y, 0, 1));
    case "last_7_days":
      return build(new Date(today.getTime() - 6 * DAY_MS), new Date(today.getTime() + DAY_MS));
    case "last_30_days":
      return build(new Date(today.getTime() - 29 * DAY_MS), new Date(today.getTime() + DAY_MS));
    case "last_90_days":
      return build(new Date(today.getTime() - 89 * DAY_MS), new Date(today.getTime() + DAY_MS));
  }
}

function parseIsoDate(s: string): Date | null {
  if (!ISO_DATE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const date = istMidnight(y, m - 1, d);
  // Reject rollovers such as 2026-02-31.
  return isoIst(date) === s ? date : null;
}

export type DateRangeResult = { ok: true; range: ResolvedRange | null } | { ok: false; error: string };

/** Resolves the tool's date arguments. `range: null` means "no date filter requested". */
export function resolveDateRange(args: DateRangeArgs, now: Date = new Date()): DateRangeResult {
  if (args.period) {
    if (args.dateFrom || args.dateTo) {
      return { ok: false, error: "Use either `period` or dateFrom/dateTo, not both." };
    }
    return { ok: true, range: resolvePeriod(args.period, now) };
  }
  if (!args.dateFrom && !args.dateTo) return { ok: true, range: null };

  const from = args.dateFrom ? parseIsoDate(args.dateFrom) : new Date(0);
  const toDay = args.dateTo ? parseIsoDate(args.dateTo) : null;
  if (!from || (args.dateTo && !toDay)) {
    return { ok: false, error: "Dates must be real calendar dates in YYYY-MM-DD format." };
  }
  const to = toDay ? new Date(toDay.getTime() + DAY_MS) : new Date(now.getTime() + DAY_MS);
  if (to <= from) return { ok: false, error: "dateTo must not be before dateFrom." };
  return { ok: true, range: build(from, to) };
}

export type ApplyDateResult = { ok: true; dateRange?: ResolvedRange["label"] } | { ok: false; error: string };

/**
 * Adds the entity's dateColumn bounds into `filterWhere` (before applyFirmScope wraps
 * it). Errors if a date filter is requested for an entity with no date column, so the
 * model is told plainly instead of silently getting an all-time figure.
 */
export function applyDateRange(
  config: Pick<EntityConfig, "dateColumn">,
  filterWhere: Record<string, unknown>,
  args: DateRangeArgs,
  now: Date = new Date()
): ApplyDateResult {
  const resolved = resolveDateRange(args, now);
  if (!resolved.ok) return resolved;
  if (!resolved.range) return { ok: true };
  if (!config.dateColumn) {
    return { ok: false, error: "This entity has no date column, so it cannot be filtered by time period." };
  }
  filterWhere[config.dateColumn] = { gte: resolved.range.from, lt: resolved.range.to };
  return { ok: true, dateRange: resolved.range.label };
}
