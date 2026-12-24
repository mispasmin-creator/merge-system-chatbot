import { isModuleEnabled } from "../scope/enabledModules.js";
/**
 * The allow-listed entity/column vocabulary for count_where/sum_where/top_n/
 * list_entities. This is what makes those tools "the safe generic" rather
 * than text-to-SQL (CLAUDE.md's tool catalog, item 12): a `filters` object
 * key is looked up here and mapped to {column, operator} — never spread
 * directly into a Prisma `where`. Prisma's real injection risk is object
 * injection through an unconstrained `where`, and this closes that door by
 * construction: the model can only ever reference a column that appears in
 * this table, with a fixed operator.
 *
 * Each entity also names its firm-scoping strategy (direct field name or a
 * relation path) so the aggregate tools can call applyFirmScope/
 * applyRelationFirmScope generically instead of re-deriving it — this MUST
 * stay consistent with scope/modelRegistry.ts; a contract test (see
 * tests/contract/entityAllowlist.test.ts) checks both use the same shape.
 */

// "pendingIfNull": the filter value is yes/no; yes matches rows where the column is still empty
// (the ERP's planned/actual pattern: a step is pending until its actual timestamp is set).
export type FilterOperator = "equals" | "contains" | "gte" | "lte" | "in" | "pendingIfNull";

export interface FilterableColumn {
  column: string;
  operator: FilterOperator;
  /** For 'in': max array length accepted, to bound query cost. */
  maxInLength?: number;
}

export interface EntityConfig {
  model: string;
  delegateKey: string;
  system: string;
  firmField: string;
  /** Columns the model/tool may filter on, keyed by the name the LLM uses. */
  filterableColumns: Record<string, FilterableColumn>;
  /** Columns that may be summed (sum_where) — numeric only. */
  summableColumns: string[];
  /** Columns usable as a groupBy dimension (top_n's `dimension`). */
  groupableColumns: string[];
  /** Default projection for list_entities. */
  defaultSelect: string[];
  /** Always applied, e.g. hiding rows the ERP has soft-deleted. The model cannot override it. */
  baseWhere?: Record<string, unknown>;
  dateColumn?: string; // used by dateRange.ts to filter count_where/sum_where/top_n/list_entities by period
}

export const ENTITY_ALLOWLIST: Record<string, EntityConfig> = {
  purchase_indent: {
    model: "PurchaseIndent",
    delegateKey: "purchaseIndent",
    system: "purchase",
    firmField: "firmName",
    filterableColumns: {
      material: { column: "material", operator: "contains" },
      priority: { column: "priority", operator: "equals" },
      typeOfIndent: { column: "typeOfIndent", operator: "equals" },
    },
    summableColumns: ["quantity"],
    groupableColumns: ["material", "priority", "typeOfIndent"],
    defaultSelect: ["id", "indentId", "firmName", "material", "quantity", "priority", "createdAt"],
    dateColumn: "createdAt",
  },
  purchase_lift: {
    model: "PurchaseLift",
    delegateKey: "purchaseLift",
    system: "purchase",
    firmField: "firmName",
    filterableColumns: {
      vendorName: { column: "vendorName", operator: "contains" },
      rawMaterialName: { column: "rawMaterialName", operator: "contains" },
      transporterName: { column: "transporterName", operator: "contains" },
    },
    summableColumns: ["qty", "liftingQty", "rate", "transporterRate"],
    groupableColumns: ["vendorName", "transporterName", "rawMaterialName"],
    defaultSelect: ["id", "liftNo", "firmName", "vendorName", "rawMaterialName", "qty", "rate", "createdAt"],
    dateColumn: "createdAt",
  },
  order_receipt: {
    model: "OrderReceipt",
    delegateKey: "orderReceipt",
    system: "order",
    firmField: "firmName",
    filterableColumns: {
      partyName: { column: "partyName", operator: "contains" },
      status: { column: "status", operator: "equals" },
      productName: { column: "productName", operator: "contains" },
    },
    summableColumns: ["quantity", "totalPoBasicValue"],
    groupableColumns: ["partyName", "status", "productName"],
    defaultSelect: ["id", "doNumber", "firmName", "partyName", "productName", "quantity", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  payment_request: {
    model: "PaymentRequest",
    delegateKey: "paymentRequest",
    system: "payment",
    firmField: "firmName",
    filterableColumns: {
      status: { column: "status", operator: "equals" },
      fmsName: { column: "fmsName", operator: "contains" },
      payTo: { column: "payTo", operator: "contains" },
    },
    summableColumns: ["amount"],
    groupableColumns: ["status", "fmsName", "payTo"],
    defaultSelect: ["id", "paymentNumber", "firmName", "fmsName", "payTo", "amount", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  store_lift: {
    model: "StoreLift",
    delegateKey: "storeLift",
    system: "store",
    firmField: "firmNameMatch",
    filterableColumns: {
      vendorName: { column: "vendorName", operator: "contains" },
      productName: { column: "productName", operator: "contains" },
    },
    summableColumns: ["billAmount", "qty", "amount"],
    groupableColumns: ["vendorName", "productName"],
    defaultSelect: ["id", "liftNumber", "vendorName", "productName", "qty", "billAmount", "timestamp"],
    dateColumn: "timestamp",
  },
  rmsales_order: {
    model: "RmSalesOrder",
    delegateKey: "rmSalesOrder",
    system: "rm-sales",
    firmField: "firmName",
    filterableColumns: {
      partyName: { column: "partyName", operator: "contains" },
      productName: { column: "productName", operator: "contains" },
      status: { column: "status", operator: "equals" },
    },
    summableColumns: ["qty", "rate"],
    groupableColumns: ["partyName", "productName", "status"],
    defaultSelect: ["id", "orderNo", "firmName", "partyName", "productName", "qty", "rate", "status"],
    dateColumn: "createdAt",
  },
  // ── Production ── only models with a DIRECT firm column are registered here.
  // ProductionJobCard/ActualRun/Costing/QcCheckpoint/etc. are relation-scoped
  // (see modelRegistry.ts) but the generic tools (count_where/list_entities/
  // sum_where/top_n) only call applyFirmScope, never applyRelationFirmScope —
  // registering a relation-scoped model here would silently fail scoping.
  // Do not add one until those tools gain relation-path support.
  production_order: {
    model: "ProductionOrder",
    delegateKey: "productionOrder",
    system: "production",
    firmField: "firmName",
    filterableColumns: {
      partyName: { column: "partyName", operator: "contains" },
      productName: { column: "productName", operator: "contains" },
      status: { column: "status", operator: "equals" },
      priority: { column: "priority", operator: "equals" },
    },
    summableColumns: ["orderQuantity", "quantityDelivered", "quantityInStock", "productionPending"],
    groupableColumns: ["partyName", "productName", "status", "priority"],
    defaultSelect: ["id", "deliveryOrderNo", "firmName", "partyName", "productName", "orderQuantity", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  production_semi_order: {
    model: "ProductionSemiOrder",
    delegateKey: "productionSemiOrder",
    system: "production",
    firmField: "firmName",
    filterableColumns: {
      semiGoodName: { column: "semiGoodName", operator: "contains" },
      status: { column: "status", operator: "equals" },
    },
    summableColumns: ["qtyPlanned"],
    groupableColumns: ["semiGoodName", "status"],
    defaultSelect: ["id", "semiGoodName", "firmName", "qtyPlanned", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  production_crushing_run: {
    model: "ProductionCrushingRun",
    delegateKey: "productionCrushingRun",
    system: "production",
    firmField: "firmName",
    filterableColumns: {
      dateOfProduction: { column: "dateOfProduction", operator: "gte" },
    },
    summableColumns: ["inputQty", "machineHours"],
    groupableColumns: [],
    defaultSelect: ["id", "firmName", "dateOfProduction", "inputQty", "machineHours", "createdAt"],
    dateColumn: "createdAt",
  },
  // ── Freight Payment ── only FreightPaymentEntry has a direct firm column;
  // Kitting/Audit/Posting/Release are 1:1 relation-scoped satellites (see
  // modelRegistry.ts) and can't be registered here until the generic tools
  // support applyRelationFirmScope (same restriction as Production above).
  freightpayment_entry: {
    model: "FreightPaymentEntry",
    delegateKey: "freightPaymentEntry",
    system: "freight-payment",
    firmField: "firmName",
    filterableColumns: {
      transporterName: { column: "transporterName", operator: "contains" },
      vehicleNumber: { column: "vehicleNumber", operator: "contains" },
      partyName: { column: "partyName", operator: "contains" },
      fmsName: { column: "fmsName", operator: "contains" },
      // ASSUMPTION (confirm with ERP team): a freight payment is pending until actualAt is set.
      pending: { column: "actualAt", operator: "pendingIfNull" },
    },
    summableColumns: ["amount", "postingAmount", "billingQty"],
    groupableColumns: ["transporterName", "partyName", "fmsName"],
    defaultSelect: ["id", "paymentNumber", "firmName", "transporterName", "vehicleNumber", "amount", "createdAt"],
    dateColumn: "createdAt",
  },
  // ── Inventory ── InventoryRawMaterial/FinishGoods/TradingMaterial are
  // DELIBERATELY NOT registered here — they store only opStock (a stale
  // opening baseline), not current stock. Real current/actual levels are
  // computed live and already served correctly by the inventory_stock tool
  // (erpApi/inventory.ts, proxying the backend's HTTP API). Adding those 3
  // models here would let count_where/sum_where sum opStock and present it
  // as current stock — wrong. Only genuinely non-derived data is registered
  // below: logged adjustments and captured daily snapshots.
  inventory_stock_adjustment: {
    model: "InventoryStockAdjustment",
    delegateKey: "inventoryStockAdjustment",
    system: "inventory",
    firmField: "firmName",
    filterableColumns: {
      itemName: { column: "itemName", operator: "contains" },
      status: { column: "status", operator: "equals" },
      materialType: { column: "materialType", operator: "equals" },
    },
    summableColumns: ["qty"],
    groupableColumns: ["itemName", "status", "materialType"],
    defaultSelect: ["id", "firmName", "itemName", "materialType", "qty", "status", "entryDate"],
    baseWhere: { deletedAt: null },
    dateColumn: "entryDate",
  },
  inventory_raw_material_history: {
    model: "InventoryRawMaterialHistory",
    delegateKey: "inventoryRawMaterialHistory",
    system: "inventory",
    firmField: "firmName",
    filterableColumns: {
      itemName: { column: "itemName", operator: "contains" },
    },
    summableColumns: ["actualLevel", "optimumQty", "maxQty"],
    groupableColumns: ["itemName"],
    defaultSelect: ["id", "firmName", "itemName", "actualLevel", "optimumQty", "maxQty", "snapshotDate"],
    dateColumn: "snapshotDate",
  },
  inventory_finished_goods_history: {
    model: "InventoryFinishedGoodsHistory",
    delegateKey: "inventoryFinishedGoodsHistory",
    system: "inventory",
    firmField: "firmName",
    filterableColumns: {
      productName: { column: "productName", operator: "contains" },
    },
    summableColumns: ["currentLevel", "salesOrderPending"],
    groupableColumns: ["productName"],
    defaultSelect: ["id", "firmName", "productName", "currentLevel", "salesOrderPending", "snapshotDate"],
    dateColumn: "snapshotDate",
  },
  // ── Services ── all four transactional models have a direct firmName
  // column, no relation-scoping restriction. ServiceMasterDropdown (pure
  // dropdown/reference data, no transactional value) is not registered.
  service_offer: {
    model: "ServiceOffer",
    delegateKey: "serviceOffer",
    system: "services",
    firmField: "firmName",
    filterableColumns: {
      vendor: { column: "vendor", operator: "contains" },
      status: { column: "status", operator: "equals" },
    },
    summableColumns: ["amount", "amountPaid", "outstanding"],
    groupableColumns: ["vendor", "status"],
    defaultSelect: ["id", "offerNo", "firmName", "vendor", "amount", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  service_job: {
    model: "ServiceJob",
    delegateKey: "serviceJob",
    system: "services",
    firmField: "firmName",
    filterableColumns: {
      vendor: { column: "vendor", operator: "contains" },
      status: { column: "status", operator: "equals" },
      checker: { column: "checker", operator: "contains" },
    },
    summableColumns: ["amount", "tdsAmount"],
    groupableColumns: ["vendor", "status", "checker"],
    defaultSelect: ["id", "serviceNo", "firmName", "vendor", "amount", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  service_payment: {
    model: "ServicePayment",
    delegateKey: "servicePayment",
    system: "services",
    firmField: "firmName",
    filterableColumns: {
      vendor: { column: "vendor", operator: "contains" },
      status: { column: "status", operator: "equals" },
      paymentMode: { column: "paymentMode", operator: "equals" },
    },
    summableColumns: ["amount", "tdsAmount", "netAmount"],
    groupableColumns: ["vendor", "status", "paymentMode"],
    defaultSelect: ["id", "paymentNumber", "firmName", "vendor", "netAmount", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  service_utility: {
    model: "ServiceUtility",
    delegateKey: "serviceUtility",
    system: "services",
    firmField: "firmName",
    filterableColumns: {
      payTo: { column: "payTo", operator: "contains" },
      department: { column: "department", operator: "equals" },
      status: { column: "status", operator: "equals" },
    },
    summableColumns: ["amount", "tdsAmount", "amountPaid", "outstanding"],
    groupableColumns: ["payTo", "department", "status"],
    defaultSelect: ["id", "utilityNo", "firmName", "payTo", "amount", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  // ── Repair ── both transactional models have a direct firmName column
  // (RepairAdvancePayment carries its own denormalized copy, not just a
  // relation to RepairTask), no relation-scoping restriction.
  // RepairMasterDropdown (reference data) is not registered.
  repair_task: {
    model: "RepairTask",
    delegateKey: "repairTask",
    system: "repair",
    firmField: "firmName",
    filterableColumns: {
      machineName: { column: "machineName", operator: "contains" },
      vendorName: { column: "vendorName", operator: "contains" },
      status: { column: "status", operator: "equals" },
      priority: { column: "priority", operator: "equals" },
      department: { column: "department", operator: "equals" },
    },
    summableColumns: ["quantity", "totalBillAmount", "toBePaidAmount", "transportationCharges"],
    groupableColumns: ["machineName", "vendorName", "status", "priority", "department"],
    defaultSelect: ["id", "taskNo", "firmName", "machineName", "vendorName", "status", "createdAt"],
    dateColumn: "createdAt",
  },
  repair_advance_payment: {
    model: "RepairAdvancePayment",
    delegateKey: "repairAdvancePayment",
    system: "repair",
    firmField: "firmName",
    filterableColumns: {
      vendorName: { column: "vendorName", operator: "contains" },
      paymentMode: { column: "paymentMode", operator: "equals" },
      paidTo: { column: "paidTo", operator: "contains" },
    },
    summableColumns: ["amount", "totalBillAmount", "toBePaidAmount"],
    groupableColumns: ["vendorName", "paymentMode", "paidTo"],
    defaultSelect: ["id", "paymentNo", "firmName", "vendorName", "amount", "paidDate", "createdAt"],
    dateColumn: "createdAt",
  },
};

const resolvedConfigs = new Map<string, EntityConfig>();

/**
 * Returns the entity's config with its firm column added to groupableColumns, so directors can
 * ask "by firm". This cannot widen access: every query is already narrowed to the user's firms
 * by applyFirmScope, so a by-firm breakdown only ever shows firms the user may see.
 */
export function getEntityConfig(entity: string): EntityConfig | undefined {
  if (!Object.prototype.hasOwnProperty.call(ENTITY_ALLOWLIST, entity)) return undefined;
  if (!isModuleEnabled(ENTITY_ALLOWLIST[entity]!.system)) return undefined; // module not connected
  let resolved = resolvedConfigs.get(entity);
  if (!resolved) {
    const base = ENTITY_ALLOWLIST[entity]!;
    resolved = base.groupableColumns.includes(base.firmField)
      ? base
      : { ...base, groupableColumns: [...base.groupableColumns, base.firmField] };
    resolvedConfigs.set(entity, resolved);
  }
  return resolved;
}

/**
 * Entities of modules connected to the chatbot (scope/enabledModules.ts). This list becomes the
 * `entity` enum in the tool schemas, so the model is never even offered a disabled module's table.
 */
export const ENTITY_KEYS = Object.keys(ENTITY_ALLOWLIST).filter((k) =>
  isModuleEnabled(ENTITY_ALLOWLIST[k]!.system)
) as [string, ...string[]];

/**
 * Markdown list of the entities this user can query and their exact column names, appended to
 * the system prompt each turn. Without it the model guesses names ("poValue" instead of
 * "totalPoBasicValue") and gives up on questions it could answer. Generated from the allowlist,
 * so it can never drift from what the tools accept; only entities in the user's systems appear.
 */
export function entityCatalogue(systems: ReadonlySet<string>): string {
  const lines: string[] = [];
  for (const key of ENTITY_KEYS) {
    const config = getEntityConfig(key)!;
    if (!systems.has(config.system)) continue;
    const parts = [
      `sum: ${config.summableColumns.join(", ") || "none"}`,
      `group by: ${config.groupableColumns.join(", ") || "none"}`,
      `filter: ${Object.keys(config.filterableColumns).join(", ") || "none"}`,
      `period filter: ${config.dateColumn ? "yes" : "no"}`,
    ];
    lines.push(`- ${key} (${config.system}): ${parts.join("; ")}`);
  }
  if (lines.length === 0) return "";
  return [
    "## Entities you can query",
    "",
    "Use these exact column names with count_where, sum_where, top_n and list_entities. Do not invent other names.",
    "",
    ...lines,
  ].join("\n");
}

/**
 * Compiles a `filters` object (LLM-supplied) into a Prisma `where` fragment,
 * using ONLY the entity's filterableColumns table. Any key not in that table
 * is silently dropped rather than passed through — the allow-list is the
 * enforcement, not a a courtesy.
 */
export function compileFilters(entity: EntityConfig, filters: Record<string, unknown>): Record<string, unknown> {
  // Under AND, so a filter on the same column can never replace the base condition.
  const where: Record<string, unknown> = entity.baseWhere ? { AND: [entity.baseWhere] } : {};
  for (const [key, value] of Object.entries(filters)) {
    const col = entity.filterableColumns[key];
    if (!col || value == null) continue;

    switch (col.operator) {
      case "equals":
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
          where[col.column] = typeof value === "string" ? { equals: value, mode: "insensitive" } : value;
        }
        break;
      case "contains":
        if (typeof value === "string" && value.length <= 100) {
          where[col.column] = { contains: value, mode: "insensitive" };
        }
        break;
      case "gte":
        if (typeof value === "number" || typeof value === "string") where[col.column] = { gte: value };
        break;
      case "lte":
        if (typeof value === "number" || typeof value === "string") where[col.column] = { lte: value };
        break;
      case "pendingIfNull": {
        const v = String(value).trim().toLowerCase();
        if (["true", "yes", "1"].includes(v)) where[col.column] = null;
        else if (["false", "no", "0"].includes(v)) where[col.column] = { not: null };
        break;
      }
      case "in":
        if (Array.isArray(value)) {
          const capped = value.slice(0, col.maxInLength ?? 20);
          where[col.column] = { in: capped };
        }
        break;
    }
  }
  return where;
}

/**
 * When a tool is asked to group by a column the chosen entity doesn't expose (e.g. `vendorName`
 * on `purchase_indent`, which has no vendor field), the error should say WHERE that column does
 * exist instead of leaving the model to guess or silently substitute another grouping. Searches
 * the same system first, then every entity. Pure lookup over the allowlist — no DB access.
 */
export function entitiesGroupableBy(column: string, preferSystem?: string): string[] {
  const hits = Object.entries(ENTITY_ALLOWLIST).filter(([, c]) => c.groupableColumns.includes(column));
  const sameSystem = hits.filter(([, c]) => c.system === preferSystem).map(([k]) => k);
  return sameSystem.length > 0 ? sameSystem : hits.map(([k]) => k);
}

export function groupableErrorMessage(entity: string, column: string, config: EntityConfig): string {
  const alternatives = entitiesGroupableBy(column, config.system);
  const hint =
    alternatives.length > 0
      ? ` "${column}" IS available on: ${alternatives.join(", ")} — retry with the right entity, do not substitute a different grouping.`
      : ` No entity supports grouping by "${column}"; tell the user that exactly and offer the valid options above.`;
  return `"${column}" is not a groupable column for ${entity}. Use one of: ${config.groupableColumns.join(", ")}.${hint}`;
}
