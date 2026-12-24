/**
 * The "default is refuse" guarantee, checked mechanically rather than by eyeballing
 * a 200+ entry table. This is what makes "forgetting a model" degrade to a refusal
 * instead of a leak.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { getModelPolicy, isRefused, MODEL_REGISTRY } from "../../../src/scope/modelRegistry.js";

function realModelNames(): string[] {
  const schema = readFileSync(new URL("../../../../../prisma/erp.prisma", import.meta.url), "utf8");
  return [...schema.matchAll(/^model ([A-Za-z0-9]+)/gm)].map((m) => m[1]!);
}

describe("modelRegistry — coverage against the real vendored schema", () => {
  const real = realModelNames();

  test("prisma/erp.prisma has exactly 215 models (sanity check on the fixture itself)", () => {
    expect(real.length).toBe(215);
  });

  test("every real model has an explicit registry entry — none fall through to the unmapped default", () => {
    const missing = real.filter((m) => !(m in MODEL_REGISTRY));
    expect(missing).toEqual([]);
  });

  test("the registry contains no entries for models that don't exist (typo guard)", () => {
    const extra = Object.keys(MODEL_REGISTRY).filter((m) => !real.includes(m));
    expect(extra).toEqual([]);
  });

  test("an unlisted model name defaults to strategy 'unmapped', which isRefused() treats as refuse", () => {
    const policy = getModelPolicy("SomeFutureModelNobodyReviewedYet");
    expect(policy.strategy).toBe("unmapped");
    expect(isRefused(policy)).toBe(true);
  });
});

describe("modelRegistry — structural invariants", () => {
  test("every 'relation' entry has a non-empty path and a field", () => {
    for (const [name, policy] of Object.entries(MODEL_REGISTRY)) {
      if (policy.strategy === "relation") {
        expect(policy.path && policy.path.length > 0).toBeTruthy();
        expect(policy.field).toBeTruthy();
      }
    }
  });

  test("every 'direct' entry has a field", () => {
    for (const [name, policy] of Object.entries(MODEL_REGISTRY)) {
      if (policy.strategy === "direct") {
        expect(policy.field).toBeTruthy();
      }
    }
  });

  test("every 'dual' entry has exactly two fields", () => {
    for (const [name, policy] of Object.entries(MODEL_REGISTRY)) {
      if (policy.strategy === "dual") {
        expect(policy.fields?.length).toBe(2);
      }
    }
  });

  test("global_with_caveat entries declare an allow-list — never expose arbitrary columns on unscopable data", () => {
    for (const [name, policy] of Object.entries(MODEL_REGISTRY)) {
      if (policy.strategy === "unscopable" && policy.policy === "global_with_caveat") {
        expect(policy.allowedColumns && policy.allowedColumns.length > 0).toBeTruthy();
      }
    }
  });

  test("the known unscopable-by-design tables are refuse, not silently allowed", () => {
    const mustRefuse = [
      "ChecklistTask",
      "ChecklistTaskTemplate",
      "ChecklistTaskHistory",
      "OrderRetentionRecord",
      "RmSalesInventory",
      "RmSalesActivityLog",
      "StoreReceived",
      "StorePcReport",
      "StorePaymentHistory",
      "PurchaseManageUsers",
      "OrderUser",
      "StoreUser",
    ];
    for (const name of mustRefuse) {
      expect(isRefused(getModelPolicy(name))).toBe(true);
    }
  });

  test("StoreReceived is flagged bigIntPk — the serializer must handle it if ever enabled", () => {
    expect(getModelPolicy("StoreReceived").bigIntPk).toBe(true);
  });

  test("StoreMaster is no_tenancy — companyName must never be treated as a firm filter column", () => {
    const policy = getModelPolicy("StoreMaster");
    expect(policy.strategy).toBe("no_tenancy");
  });
});
