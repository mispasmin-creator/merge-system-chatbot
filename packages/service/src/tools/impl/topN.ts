import { z } from "zod";
import { registerTool } from "../registry.js";
import { ENTITY_KEYS, getEntityConfig, compileFilters } from "../entityAllowlist.js";
import { applyFirmScope } from "../../scope/firmScope.js";
import { asDelegate, groupByScoped } from "../../repos/base.repo.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { DateRangeFields, applyDateRange } from "../dateRange.js";
import { FiltersArraySchema, filtersArrayToRecord, optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    entity: z.enum(ENTITY_KEYS),
    dimension: z.string().describe("Which column to rank by, e.g. 'vendorName' or 'partyName'."),
    metric: z.string().describe("Which summable numeric column to rank on, e.g. 'amount'."),
    n: defaultedNullable(z.number().int().min(1).max(20), 10),
    filters: FiltersArraySchema.describe("Key/value filters, e.g. [{key:'status',value:'Pending'}]."),
    firmFilter: optionalNullable(z.string()),
    ...DateRangeFields,
  })
  .strict();

registerTool({
  name: "top_n",
  description:
    "Ranks a dimension (vendor, party, product, etc.) by a summed metric — e.g. 'top 5 vendors " +
    "by purchase value'. Firm-scoped automatically.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const config = getEntityConfig(args.entity);
    if (!config || !ctx.scope.systems.has(config.system)) {
      return { error: "Unknown or inaccessible entity.", rowCount: 0, truncated: false };
    }
    if (!config.groupableColumns.includes(args.dimension)) {
      return { error: `"${args.dimension}" is not a groupable column for ${args.entity}. Use one of: ${config.groupableColumns.join(", ")}.`, rowCount: 0, truncated: false };
    }
    if (!config.summableColumns.includes(args.metric)) {
      return { error: `"${args.metric}" is not a summable column for ${args.entity}. Use one of: ${config.summableColumns.join(", ")}.`, rowCount: 0, truncated: false };
    }

    const unioned = new Set<string>();
    for (const p of ctx.scope.pages) {
      if (!p.startsWith(`${config.system}:`)) continue;
      for (const f of ctx.scope.pageFirms.get(p) ?? []) unioned.add(f);
    }
    let firms = [...unioned];
    if (args.firmFilter) {
      const resolved = firms.find((f) => f.toLowerCase() === args.firmFilter!.toLowerCase());
      if (!resolved) return { error: new FirmNotInScopeError(args.firmFilter).message, rowCount: 0, truncated: false };
      firms = [resolved];
    }
    if (firms.length === 0) return { rankings: [], rowCount: 0, truncated: false, note: "No firm access." };

    const filterWhere = compileFilters(config, filtersArrayToRecord(args.filters));
    const dateApplied = applyDateRange(config, filterWhere, args);
    if (!dateApplied.ok) return { error: dateApplied.error, rowCount: 0, truncated: false };
    // Skip rows with no dimension value or no metric. Postgres sorts NULL first under DESC, so
    // blank/incomplete ERP rows (seen in real purchase_lift data) otherwise take a top-N slot
    // and show up as a "null" vendor. Uses AND because the firm predicate owns the OR key.
    const where0 = filterWhere as Record<string, unknown>;
    where0.AND = [
      ...(Array.isArray(where0.AND) ? where0.AND : []),
      { [args.dimension]: { not: null } },
      { [args.metric]: { not: null } },
    ];
    const where = applyFirmScope(config.model, config.firmField, firms as never, ctx.scope.scopeHash, filterWhere);
    const erp = ctx.erp as unknown as Record<string, unknown>;

    const rows = (await groupByScoped(asDelegate(erp[config.delegateKey]), config.model, where, ctx.scope.scopeHash, {
      by: [args.dimension],
      _sum: { [args.metric]: true },
      orderBy: { _sum: { [args.metric]: "desc" } },
      take: args.n,
    })) as Array<Record<string, unknown>>;

    return { rankings: rows, rowCount: rows.length, truncated: false, dateRange: dateApplied.dateRange };
  },
});
