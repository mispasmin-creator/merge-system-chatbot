/**
 * Proxies GET /api/inventory/{raw-material,finished-goods,trading-material}
 * for derived stock-level data. Direct SQL over InventoryRawMaterial etc.
 * would be WRONG here — actual_level/current_level are computed at request
 * time from opStock plus live cross-module reads (src/inventory/shared/
 * inventoryFormulas.js + inventorySync.service.js), not stored columns.
 *
 * Every call here passes exactly ONE resolved firm — never 'All' (the
 * backend controller treats firm==='All' as "no filter", i.e. every firm —
 * see rawMaterial.controller.js:20, `firm && firm !== 'All' ? normalizeFirmName(firm) : null`).
 * client.ts's erpApiGet already refuses firm=all defensively; this module
 * just never constructs that call in the first place.
 */
import { erpApiGet, type ErpApiClientConfig } from "./client.js";
import type { CanonicalFirm } from "../scope/firmAliases.js";

export type InventoryCategory = "raw-material" | "finished-goods" | "trading-material";

export interface InventoryItem {
  id: number;
  firm_name: string;
  item_name?: string; // raw-material
  product_name?: string; // finished-goods / trading-material
  unit?: string;
  op_stock: number;
  stock_adjustment: number;
  actual_level?: number; // raw-material's field name for the derived level
  current_level?: number; // finished-goods / trading-material's field name
  optimum_qty?: number;
  max_stock?: number;
  product_rate?: number;
  [key: string]: unknown;
}

interface InventoryListResponse {
  success: boolean;
  data: InventoryItem[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

/**
 * Fetches one category for ONE canonical firm. Callers needing multiple firms
 * (e.g. a caller with 3 firms in scope) must call this once per firm and
 * merge results themselves — see tools/impl/inventoryStock.ts.
 */
export async function fetchInventoryForFirm(
  config: ErpApiClientConfig,
  category: InventoryCategory,
  firm: CanonicalFirm,
  itemSearch?: string
): Promise<InventoryItem[]> {
  const response = await erpApiGet<InventoryListResponse>(config, `/inventory/${category}`, {
    firm,
    search: itemSearch,
    pageSize: 200,
  });
  return response.data ?? [];
}

/** Normalizes the two derived-level field names (actual_level vs current_level) into one. */
export function derivedLevel(item: InventoryItem): number | undefined {
  return item.actual_level ?? item.current_level;
}

export function itemDisplayName(item: InventoryItem): string {
  return item.item_name ?? item.product_name ?? "";
}
