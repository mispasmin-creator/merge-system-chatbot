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

export type FilterOperator = "equals" | "contains" | "gte" | "lte" | "in";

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
  dateColumn?: string; // for trend_series / compare_periods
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
  },
};

export function getEntityConfig(entity: string): EntityConfig | undefined {
  return ENTITY_ALLOWLIST[entity];
}

export const ENTITY_KEYS = Object.keys(ENTITY_ALLOWLIST) as [string, ...string[]];

/**
 * Compiles a `filters` object (LLM-supplied) into a Prisma `where` fragment,
 * using ONLY the entity's filterableColumns table. Any key not in that table
 * is silently dropped rather than passed through — the allow-list is the
 * enforcement, not a a courtesy.
 */
export function compileFilters(entity: EntityConfig, filters: Record<string, unknown>): Record<string, unknown> {
  const where: Record<string, unknown> = {};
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
