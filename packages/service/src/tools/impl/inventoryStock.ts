/**
 * inventory_stock — MUST proxy the existing HTTP API, never query
 * InventoryRawMaterial/FinishGoods/TradingMaterial directly. Stock levels are
 * derived at request time from opStock plus live cross-module reads
 * (src/inventory/shared/inventoryFormulas.js + inventorySync.service.js) —
 * a raw SQL read of the stored columns alone would be wrong.
 *
 * Firm scoping here is unusual: raw-material and finished-goods page grants
 * are FIRM-SUFFIXED in the registry (Inventory_RawMaterial_Purab, etc. — see
 * systemRegistry.js:497-503's special-case for the inventory system), so the
 * caller's actual per-firm access is read off THOSE page keys, not a single
 * blanket "inventory" grant. trading-material has no firm suffix, so it uses
 * the union of firms across all inventory pages instead.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { fetchInventoryForFirm, derivedLevel, itemDisplayName, type InventoryCategory } from "../../erpApi/inventory.js";
import type { CanonicalFirm } from "../../scope/firmAliases.js";
import { optionalNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    category: z.enum(["raw-material", "finished-goods", "trading-material"]),
    firmFilter: optionalNullable(z.string()).describe("Optional: narrow to one firm already in your access."),
    itemSearch: optionalNullable(z.string().max(80)),
    belowOptimumOnly: optionalNullable(z.boolean()).describe("Only return items where actual/current stock is below the optimum level."),
  })
  .strict();

const CATEGORY_PAGE_PREFIX: Record<InventoryCategory, string | null> = {
  "raw-material": "Inventory_RawMaterial_",
  "finished-goods": "Inventory_FinishGood_",
  "trading-material": null, // no firm suffix — Inventory_TradingMaterial is a single cross-firm page
};

function firmsForCategory(scope: { pages: ReadonlySet<string>; pageFirms: ReadonlyMap<string, ReadonlySet<CanonicalFirm>> }, category: InventoryCategory): Set<CanonicalFirm> {
  const prefix = CATEGORY_PAGE_PREFIX[category];
  const result = new Set<CanonicalFirm>();

  if (prefix) {
    for (const pageKey of scope.pages) {
      if (pageKey.startsWith(`inventory:${prefix}`)) {
        for (const f of scope.pageFirms.get(pageKey) ?? []) result.add(f);
      }
    }
  } else {
    // trading-material / any non-firm-suffixed page: union across all inventory pages in scope.
    for (const pageKey of scope.pages) {
      if (pageKey.startsWith("inventory:")) {
        for (const f of scope.pageFirms.get(pageKey) ?? []) result.add(f);
      }
    }
  }
  return result;
}

registerTool({
  name: "inventory_stock",
  description:
    "Looks up current stock levels for raw material, finished goods, or trading material. " +
    "Stock levels are computed live (not a stored snapshot), so this always reflects the " +
    "same numbers the Inventory dashboard shows. Firm-scoped automatically.",
  argsSchema: ArgsSchema,
  systems: ["inventory"],
  async handler(args, ctx) {
    const firms = firmsForCategory(ctx.scope, args.category);
    let targetFirms = [...firms];

    if (args.firmFilter) {
      const resolved = targetFirms.find((f) => f.toLowerCase() === args.firmFilter!.toLowerCase());
      if (!resolved) {
        return { error: `You don't have inventory access for firm "${args.firmFilter}".`, rowCount: 0, truncated: false };
      }
      targetFirms = [resolved];
    }

    if (targetFirms.length === 0) {
      return { items: [], rowCount: 0, truncated: false, note: "No inventory access for this category." };
    }

    // One HTTP call PER firm — never firm=All (erpApi/client.ts refuses it anyway,
    // but the real control is that we only ever construct one-firm calls here).
    const perFirmResults = await Promise.all(
      targetFirms.map((firm) =>
        fetchInventoryForFirm(ctx.erpApiConfig, args.category, firm, args.itemSearch)
      )
    );

    let items = perFirmResults.flat();

    if (args.belowOptimumOnly) {
      items = items.filter((item) => {
        const level = derivedLevel(item);
        return level !== undefined && item.optimum_qty !== undefined && level < item.optimum_qty;
      });
    }

    const projected = items.slice(0, 100).map((item) => ({
      firmName: item.firm_name,
      itemName: itemDisplayName(item),
      unit: item.unit,
      currentLevel: derivedLevel(item),
      optimumLevel: item.optimum_qty,
      maxLevel: item.max_stock,
    }));

    return {
      items: projected,
      rowCount: projected.length,
      truncated: items.length > 100,
      firmsCovered: targetFirms,
    };
  },
});
