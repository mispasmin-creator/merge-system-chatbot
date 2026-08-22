/**
 * Tests for the enforcement mechanism itself (Invariant #3): an unscoped query
 * cannot execute. These are the tests that must fail LOUDLY if anyone ever
 * "simplifies" firmScope.ts to skip the brand check.
 */
import { describe, test, expect } from "bun:test";
import {
  applyFirmScope,
  applyRelationFirmScope,
  markDeliberatelyUnscoped,
  assertScoped,
  UnscopedQueryError,
  ScopeMismatchError,
} from "../../../src/scope/firmScope.js";
import { buildAliasIndex } from "../../../src/scope/firmAliases.js";

describe("assertScoped — the brand check", () => {
  test("throws UnscopedQueryError on a plain object with no brand", () => {
    expect(() => assertScoped("PurchaseIndent", {}, "hash1")).toThrow(UnscopedQueryError);
  });

  test("throws UnscopedQueryError on undefined where", () => {
    expect(() => assertScoped("PurchaseIndent", undefined, "hash1")).toThrow(UnscopedQueryError);
  });

  test("a where branded by applyFirmScope for the SAME model+scopeHash passes", () => {
    const where = applyFirmScope("PurchaseIndent", "Firm Name", ["Purab"], "hash1");
    expect(() => assertScoped("PurchaseIndent", where, "hash1")).not.toThrow();
  });

  test("a where branded for a DIFFERENT model throws even if it looks scoped", () => {
    const where = applyFirmScope("PurchaseIndent", "Firm Name", ["Purab"], "hash1");
    expect(() => assertScoped("OrderReceipt", where, "hash1")).toThrow(UnscopedQueryError);
  });

  test("a where branded for a DIFFERENT scopeHash throws ScopeMismatchError — catches cross-request reuse", () => {
    const where = applyFirmScope("PurchaseIndent", "Firm Name", ["Purab"], "hash1");
    expect(() => assertScoped("PurchaseIndent", where, "hash2")).toThrow(ScopeMismatchError);
  });

  test("copy-pasting the shape of a branded where by hand (no real symbol) still throws", () => {
    // Simulates the exact human mistake this mechanism defends against: an author
    // who read the branded shape and reconstructed it with a string key instead of
    // calling applyFirmScope. Symbols can't be faked by object literals with string keys.
    const fakeWhere = { OR: [{ firmName: { equals: "Purab" } }], __SCOPED__: { model: "PurchaseIndent", scopeHash: "hash1" } };
    expect(() => assertScoped("PurchaseIndent", fakeWhere, "hash1")).toThrow(UnscopedQueryError);
  });
});

describe("applyFirmScope — predicate shape", () => {
  test("compiles an OR of alias matchers for the requested firms", () => {
    const index = buildAliasIndex();
    const where = applyFirmScope("PurchaseIndent", "Firm Name", ["Purab"], "h", {}, index);
    expect(Array.isArray((where as any).OR)).toBe(true);
    expect((where as any).OR.length).toBeGreaterThan(0);
  });

  test("an empty firm set produces a predicate that matches nothing, never an unfiltered query", () => {
    const index = buildAliasIndex();
    const where = applyFirmScope("PurchaseIndent", "Firm Name", [], "h", {}, index);
    const or = (where as any).OR as Array<Record<string, unknown>>;
    expect(or.length).toBe(1);
    expect(JSON.stringify(or[0])).toContain("__no_firm_access__");
  });

  test("caller-supplied where fields survive alongside the firm predicate", () => {
    const index = buildAliasIndex();
    const where = applyFirmScope("PurchaseIndent", "Firm Name", ["Purab"], "h", { status: "Pending" }, index);
    expect((where as any).status).toBe("Pending");
  });
});

describe("applyRelationFirmScope — nested relation path compilation", () => {
  test("nests the predicate under the relation chain with explicit `is:`", () => {
    const index = buildAliasIndex();
    const where = applyRelationFirmScope(
      "PurchaseHodApproval",
      ["indent"],
      "Firm Name",
      ["Purab"],
      "h",
      {},
      index
    );
    expect((where as any).indent?.is?.OR).toBeDefined();
  });

  test("a multi-hop chain nests correctly in order", () => {
    const index = buildAliasIndex();
    const where = applyRelationFirmScope(
      "PurchaseReceipt",
      ["lift", "indent"],
      "Firm Name",
      ["Purab"],
      "h",
      {},
      index
    );
    expect((where as any).lift?.is?.indent?.is?.OR).toBeDefined();
  });

  test("still passes the brand check", () => {
    const where = applyRelationFirmScope("PurchaseReceipt", ["lift", "indent"], "Firm Name", ["Purab"], "h");
    expect(() => assertScoped("PurchaseReceipt", where, "h")).not.toThrow();
  });
});

describe("markDeliberatelyUnscoped — the one reviewed escape hatch", () => {
  test("produces a where that passes the brand check with no firm predicate", () => {
    const where = markDeliberatelyUnscoped("ChecklistDepartment", "h", { active: true });
    expect(() => assertScoped("ChecklistDepartment", where, "h")).not.toThrow();
    expect((where as any).OR).toBeUndefined();
    expect((where as any).active).toBe(true);
  });
});
