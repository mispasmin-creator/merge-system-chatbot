/**
 * Entity configs, stage chains and ID lookups name columns and pages as plain strings, so TypeScript
 * cannot notice when the ERP renames one. This checks them against the generated ERP client and the
 * vendored page registry, so a re-vendor that breaks a tool fails here rather than in a user's chat.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { Prisma } from "../../generated/erp-client/index.js";
import { ENTITY_ALLOWLIST, compileFilters } from "../../src/tools/entityAllowlist.js";
import { PROCESS_CHAINS } from "../../src/repos/stageChains.js";
import { SYSTEM_REGISTRY } from "../../src/scope/vendored/systemRegistry.js";
import { isModuleEnabled } from "../../src/scope/enabledModules.js";

const fields = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, new Map(m.fields.map((f) => [f.name, f]))]));

describe("names used by the tools exist in the ERP schema", () => {
  for (const [key, c] of Object.entries(ENTITY_ALLOWLIST)) {
    if (!isModuleEnabled(c.system)) continue;
    test(key, () => {
      const f = fields.get(c.model)!;
      const used = [c.firmField, ...c.summableColumns, ...c.groupableColumns, ...c.defaultSelect, ...Object.keys(c.baseWhere ?? {}),
        ...Object.values(c.filterableColumns).map((x) => x.column), ...(c.dateColumn ? [c.dateColumn] : [])];
      expect(used.filter((x) => !f.has(x))).toEqual([]);
      expect(c.summableColumns.filter((x) => !["Int", "Float", "Decimal", "BigInt"].includes(f.get(x)!.type))).toEqual([]);
      // A table with soft-deleted rows must hide them.
      if (f.has("deletedAt")) expect(c.baseWhere).toEqual({ deletedAt: null });
    });
  }

  for (const chain of Object.values(PROCESS_CHAINS)) {
    test(`stages of ${chain.key}`, () => {
      const f = fields.get(chain.model)!;
      const used = [...chain.itemSelect, ...Object.keys(chain.base ?? {}), ...chain.stages.flatMap((s) => Object.keys(s.pending))];
      expect(used.filter((x) => !f.has(x))).toEqual([]);
    });
  }

  test("ID lookups point at pages that exist", () => {
    const src = readFileSync(new URL("../../src/tools/impl/resolveEntity.ts", import.meta.url), "utf8");
    const routes = [...src.matchAll(/system: "([^"]+)", pageKeyHint: "([^"]+)"/g)].filter((m) => isModuleEnabled(m[1]!));
    expect(routes.length).toBeGreaterThan(0);
    const missing = routes.filter((m) => !SYSTEM_REGISTRY[m[1]!]!.pages.some((p) => p.key === m[2]));
    expect(missing.map((m) => m[2])).toEqual([]);
  });
});

test("a filter cannot remove the soft-delete condition", () => {
  const c = ENTITY_ALLOWLIST.inventory_stock_adjustment!;
  expect(compileFilters(c, { deletedAt: "x", status: "In" }).AND).toEqual([{ deletedAt: null }]);
});
