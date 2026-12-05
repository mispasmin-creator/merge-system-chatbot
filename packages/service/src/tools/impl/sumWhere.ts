import { z } from "zod";
import { registerTool } from "../registry.js";
import { ENTITY_KEYS, getEntityConfig, compileFilters } from "../entityAllowlist.js";
import { applyFirmScope } from "../../scope/firmScope.js";
import { asDelegate, groupByScoped, aggregateScoped } from "../../repos/base.repo.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { DateRangeFields, applyDateRange } from "../dateRange.js";
import { FiltersArraySchema, filtersArrayToRecord, optionalNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    entity: z.enum(ENTITY_KEYS),
    metric: z.string().describe("A summable numeric column for this entity, e.g. 'amount' or 'quantity'."),
    filters: FiltersArraySchema.describe("Key/value filters, e.g. [{key:'status',value:'Pending'}]."),
    groupBy: optionalNullable(z.string()),
    firmFilter: optionalNullable(z.string()),
    ...DateRangeFields,
  })
  .strict();

registerTool({
  name: "sum_where",
  description:
    "Sums a numeric column (e.g. amount, quantity) for records matching filters, optionally " +
    "grouped by a dimension. Use for money/quantity total questions.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const config = getEntityConfig(args.entity);
    if (!config || !ctx.scope.systems.has(config.system)) {
      return { error: "Unknown or inaccessible entity.", rowCount: 0, truncated: false };
    }
    if (!config.summableColumns.includes(args.metric)) {
      return { error: `"${args.metric}" is not a summable column for ${args.entity}. Use one of: ${config.summableColumns.join(", ")}.`, rowCount: 0, truncated: false };
    }
    if (args.groupBy && !config.groupableColumns.includes(args.groupBy)) {
      return { error: `"${args.groupBy}" is not a groupable column for ${args.entity}. Use one of: ${config.groupableColumns.join(", ")}.`, rowCount: 0, truncated: false };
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
    if (firms.length === 0) return { sum: 0, rowCount: 1, truncated: false, note: "No firm access." };

    const filterWhere = compileFilters(config, filtersArrayToRecord(args.filters));
    const dateApplied = applyDateRange(config, filterWhere, args);
    if (!dateApplied.ok) return { error: dateApplied.error, rowCount: 0, truncated: false };
    const where = applyFirmScope(config.model, config.firmField, firms as never, ctx.scope.scopeHash, filterWhere);
    const erp = ctx.erp as unknown as Record<string, unknown>;

    if (!args.groupBy) {
      // Ungrouped — a real SQL SUM via aggregate(), not a per-row groupBy.
      const result = (await aggregateScoped(
        asDelegate(erp[config.delegateKey]),
        config.model,
        where,
        ctx.scope.scopeHash,
        { _sum: { [args.metric]: true } }
      )) as { _sum: Record<string, number | null> };
      return { sum: result._sum[args.metric] ?? 0, rowCount: 1, truncated: false, dateRange: dateApplied.dateRange };
    }

    const rows = (await groupByScoped(
      asDelegate(erp[config.delegateKey]),
      config.model,
      where,
      ctx.scope.scopeHash,
      { by: [args.groupBy], _sum: { [args.metric]: true } }
    )) as Array<Record<string, unknown>>;

    return { groups: rows, rowCount: rows.length, truncated: false, dateRange: dateApplied.dateRange };
  },
});
