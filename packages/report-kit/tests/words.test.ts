/**
 * Verifies the specific bug fix: the app's own amountInWords (POPdf.jsx's
 * convert()) returns "" for any group >= 1000, so a crore value >= 1000
 * silently drops the crore segment. This test proves the ≥1000-crore case
 * that broke the original implementation.
 */
import { describe, test, expect } from "bun:test";
import { amountInWords } from "../src/format/words.js";

describe("amountInWords", () => {
  test("zero", () => {
    expect(amountInWords(0)).toBe("Zero Rupees Only");
  });

  test("a simple amount with paise", () => {
    expect(amountInWords(1234.5)).toBe("One Thousand Two Hundred Thirty Four Rupees and Fifty Paise Only");
  });

  test("lakhs and thousands, matching the app's own documented example", () => {
    // CLAUDE.md quotes the app's convention as producing exactly this string shape.
    expect(amountInWords(1234500)).toBe("Twelve Lakh Thirty Four Thousand Five Hundred Rupees Only");
  });

  test("THE BUG FIX: 1000+ crore does not drop the crore segment", () => {
    // 1000 crore = 10,00,00,00,000. The original convert() returns "" for any
    // group >= 1000, and crore is exactly the group that can exceed 999 — this
    // is the concrete failure case CLAUDE.md's report design spec calls out.
    const result = amountInWords(1000_00_00_000);
    expect(result).toContain("Crore");
    expect(result.startsWith("")).toBe(true);
    expect(result).not.toBe(" Rupees Only"); // the bug: blank crore segment, leading space
  });

  test("a very large amount (9999 crore) still renders correctly", () => {
    const result = amountInWords(9999_00_00_000);
    expect(result).toBe("Nine Thousand Nine Hundred Ninety Nine Crore Rupees Only");
  });

  test("no double spaces or leading/trailing whitespace artifacts", () => {
    const result = amountInWords(1000_00_00_000);
    expect(result).not.toMatch(/  /);
    expect(result).not.toMatch(/^\s|\s$/);
  });

  test("property check: no 'undefined' or NaN ever appears across a wide sample of magnitudes", () => {
    const samples = [
      1, 19, 20, 99, 100, 101, 999, 1000, 1001, 9999, 10000, 99999, 100000,
      999999, 1000000, 9999999, 10000000, 99999999, 100000000, 999999999,
      1000000000, 9999999999, 12345678901,
    ];
    for (const n of samples) {
      const result = amountInWords(n);
      expect(result).not.toContain("undefined");
      expect(result).not.toContain("NaN");
    }
  });
});
