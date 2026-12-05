import { describe, expect, test } from "bun:test";
import { applyDateRange, resolveDateRange, resolvePeriod } from "../../../src/tools/dateRange.js";

// 2026-12-04 10:00 IST (a Friday) == 04:30 UTC
const NOW = new Date("2026-12-04T04:30:00Z");

describe("resolvePeriod (IST boundaries)", () => {
  test("last_month is November 2026", () => {
    const r = resolvePeriod("last_month", NOW);
    expect(r.label).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    // Midnight IST = 18:30 UTC the day before.
    expect(r.from.toISOString()).toBe("2026-10-31T18:30:00.000Z");
    expect(r.to.toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });

  test("this_month and this_quarter", () => {
    expect(resolvePeriod("this_month", NOW).label).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolvePeriod("this_quarter", NOW).label).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(resolvePeriod("last_quarter", NOW).label).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });

  test("January rolls last_month back to the previous December", () => {
    const jan = new Date("2027-01-15T06:00:00Z");
    expect(resolvePeriod("last_month", jan).label).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolvePeriod("last_quarter", jan).label).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });

  test("weeks start on Monday", () => {
    expect(resolvePeriod("this_week", NOW).label).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(resolvePeriod("last_week", NOW).label).toEqual({ from: "2026-11-23", to: "2026-11-29" });
  });

  test("late-evening UTC that is already tomorrow in IST", () => {
    // 2026-12-04 20:00 UTC == 2026-12-05 01:30 IST
    const late = new Date("2026-12-04T20:00:00Z");
    expect(resolvePeriod("today", late).label).toEqual({ from: "2026-12-05", to: "2026-12-05" });
    expect(resolvePeriod("yesterday", late).label).toEqual({ from: "2026-12-04", to: "2026-12-04" });
  });

  test("rolling windows include today", () => {
    expect(resolvePeriod("last_7_days", NOW).label).toEqual({ from: "2026-11-28", to: "2026-12-04" });
    expect(resolvePeriod("last_30_days", NOW).label).toEqual({ from: "2026-11-05", to: "2026-12-04" });
  });

  test("this_year / last_year", () => {
    expect(resolvePeriod("this_year", NOW).label).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(resolvePeriod("last_year", NOW).label).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });
});

describe("resolveDateRange", () => {
  test("no arguments means no filter", () => {
    expect(resolveDateRange({}, NOW)).toEqual({ ok: true, range: null });
  });

  test("explicit inclusive dates", () => {
    const r = resolveDateRange({ dateFrom: "2026-03-01", dateTo: "2026-03-31" }, NOW);
    expect(r.ok && r.range?.label).toEqual({ from: "2026-03-01", to: "2026-03-31" });
  });

  test("open-ended start or end", () => {
    const onlyFrom = resolveDateRange({ dateFrom: "2026-11-01" }, NOW);
    expect(onlyFrom.ok && onlyFrom.range?.label.from).toBe("2026-11-01");
    const onlyTo = resolveDateRange({ dateTo: "2026-03-31" }, NOW);
    expect(onlyTo.ok && onlyTo.range?.label.to).toBe("2026-03-31");
  });

  test("rejects invalid, rolled-over, reversed and mixed input", () => {
    expect(resolveDateRange({ dateFrom: "01/03/2026" }, NOW).ok).toBe(false);
    expect(resolveDateRange({ dateFrom: "2026-02-31" }, NOW).ok).toBe(false);
    expect(resolveDateRange({ dateFrom: "2026-05-02", dateTo: "2026-05-01" }, NOW).ok).toBe(false);
    expect(resolveDateRange({ period: "today", dateFrom: "2026-05-01" }, NOW).ok).toBe(false);
  });
});

describe("applyDateRange", () => {
  test("writes Date bounds on the allow-listed date column only", () => {
    const where: Record<string, unknown> = { status: "Pending" };
    const res = applyDateRange({ dateColumn: "createdAt" }, where, { period: "last_month" }, NOW);
    expect(res.ok).toBe(true);
    expect(where.status).toBe("Pending");
    const bound = where.createdAt as { gte: Date; lt: Date };
    expect(bound.gte).toBeInstanceOf(Date);
    expect(bound.lt).toBeInstanceOf(Date);
  });

  test("errors plainly when the entity has no date column", () => {
    const res = applyDateRange({}, {}, { period: "last_month" }, NOW);
    expect(res.ok).toBe(false);
  });

  test("no date args leaves the where untouched", () => {
    const where: Record<string, unknown> = {};
    expect(applyDateRange({}, where, {}, NOW)).toEqual({ ok: true });
    expect(where).toEqual({});
  });
});
