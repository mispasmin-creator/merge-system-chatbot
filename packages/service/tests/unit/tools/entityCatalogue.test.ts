import { describe, expect, test } from "bun:test";
import {
  compileFilters,
  entityCatalogue,
  getEntityConfig,
  ENTITY_ALLOWLIST,
  ENTITY_KEYS,
} from "../../../src/tools/entityAllowlist.js";
import { DEEPLINK_PATHS } from "../../../src/scope/vendored/deeplinkPaths.generated.js";
import { ENABLED_MODULES } from "../../../src/scope/enabledModules.js";

describe("entityCatalogue", () => {
  test("every entity's system key exists in the ERP system registry", () => {
    // A typo here (e.g. "freightpayment" vs "freight-payment") silently hides the entity from
    // every user, because scope.systems never contains the misspelt key. Checks ALL entities,
    // including those of modules that are switched off, so they still work when re-enabled.
    const known = new Set(Object.keys(DEEPLINK_PATHS));
    for (const config of Object.values(ENTITY_ALLOWLIST)) expect(known.has(config.system)).toBe(true);
  });

  test("only entities of enabled modules are offered to the model", () => {
    expect(ENTITY_KEYS.length).toBeGreaterThan(0);
    for (const key of ENTITY_KEYS) expect(ENABLED_MODULES.has(getEntityConfig(key)!.system)).toBe(true);
    for (const off of ["store_lift", "payment_request", "rmsales_order", "freightpayment_entry", "service_job", "repair_task"]) {
      expect(ENTITY_KEYS).not.toContain(off);
      expect(getEntityConfig(off)).toBeUndefined();
    }
    for (const on of ["purchase_indent", "purchase_lift", "order_receipt", "production_order", "inventory_stock_adjustment"]) {
      expect(ENTITY_KEYS).toContain(on);
    }
  });

  test("lists only entities in the user's systems, with exact column names", () => {
    const text = entityCatalogue(new Set(["order"]));
    expect(text).toContain("order_receipt");
    expect(text).toContain("totalPoBasicValue");
    expect(text).not.toContain("purchase_indent");
  });

  test("disabled modules never appear, even if a scope somehow lists them", () => {
    const text = entityCatalogue(new Set(["payment", "store", "freight-payment"]));
    expect(text).toBe("");
  });

  test("is empty for a user with no systems", () => {
    expect(entityCatalogue(new Set())).toBe("");
  });

  test("firm column is groupable for every enabled entity", () => {
    for (const key of ENTITY_KEYS) {
      const config = getEntityConfig(key)!;
      expect(config.groupableColumns).toContain(config.firmField);
    }
  });

  test("pending filter (pendingIfNull) maps to the column being empty", () => {
    // freightpayment_entry is switched off, but its config is the one using this operator.
    const config = ENTITY_ALLOWLIST.freightpayment_entry!;
    expect(compileFilters(config, { pending: "yes" })).toEqual({ actualAt: null });
    expect(compileFilters(config, { pending: "false" })).toEqual({ actualAt: { not: null } });
    expect(compileFilters(config, { pending: "maybe" })).toEqual({});
  });

  test("unknown and prototype keys are not entities", () => {
    expect(getEntityConfig("nope")).toBeUndefined();
    expect(getEntityConfig("toString")).toBeUndefined();
  });
});
