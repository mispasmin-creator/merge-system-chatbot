import { describe, expect, test } from "bun:test";
import { checkGrounding } from "../../../src/guard/grounding.js";

const sumResult = [{ entity: "order_receipt", total: 55933063.4199, rowCount: 16, dateRange: { from: "2026-11-01", to: "2026-11-30" } }];

describe("checkGrounding", () => {
  test("plain numbers present in tool results are grounded", () => {
    expect(checkGrounding("You received 16 orders worth 55933063.4199.", sumResult).ok).toBe(true);
  });

  test("Western comma grouping of a real figure is grounded", () => {
    expect(checkGrounding("Total PO value: 55,933,063.42 across 16 orders.", sumResult).ok).toBe(true);
  });

  test("Indian comma grouping of a real figure is grounded", () => {
    expect(checkGrounding("Total PO value: ₹5,59,33,063 across 16 orders.", sumResult).ok).toBe(true);
  });

  test("rounding to 0, 1 or 2 decimals is grounded", () => {
    expect(checkGrounding("55933063 / 55933063.4 / 55933063.42", sumResult).ok).toBe(true);
  });

  test("an invented number is rejected", () => {
    const r = checkGrounding("You received 17 orders worth 55,933,064.", sumResult);
    expect(r.ok).toBe(false);
    expect(r.ungroundedTokens).toContain("17");
    expect(r.ungroundedTokens).toContain("55,933,064");
  });

  test("an invented ID is rejected", () => {
    const r = checkGrounding("See order RI-999.", sumResult);
    expect(r.ok).toBe(false);
    expect(r.ungroundedTokens).toContain("RI-999");
  });

  test("dates returned in dateRange are grounded", () => {
    expect(checkGrounding("From 2026-11-01 to 2026-11-30.", sumResult).ok).toBe(true);
  });

  test("echoing the user's own message or today's date is grounded", () => {
    const trusted = "Total payments between 31 February and 5 March 2026-12-05";
    expect(checkGrounding("31 February is not a real date.", [], trusted).ok).toBe(true);
    expect(checkGrounding("I can't approve RI-001; access is read-only.", [], "Approve RI-001 for me").ok).toBe(true);
    expect(checkGrounding("Payments total 99,000.", [], trusted).ok).toBe(false);
  });

  test("no tools and no data-shaped claims is fine; a number without tools is not", () => {
    expect(checkGrounding("Hello! How can I help?", []).ok).toBe(true);
    expect(checkGrounding("You have 42 open orders.", []).ok).toBe(false);
  });
});
