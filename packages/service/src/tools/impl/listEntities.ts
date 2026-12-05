/**
 * The missing piece the earlier live test surfaced: count_where/sum_where/
 * top_n are aggregates, but nothing returned an actual row-level listing for
 * a generic entity (only pending_items, which is purchase-indent-stage-
 * specific). Without this tool the model can truthfully say "I know the
 * count but can't list the rows" — which it did, correctly, rather than
 * fabricating rows — but that's a real capability gap, not a guardrail
 * behaving as intended. This tool closes it the same allow-listed way as
 * the aggregates: fixed entity/column vocabulary, never a free-form query.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { ENTITY_KEYS, getEntityConfig, compileFilters } from "../entityAllowlist.js";
import { applyFirmScope } from "../../scope/firmScope.js";
import { asDelegate, findManyScoped } from "../../repos/base.repo.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { DateRangeFields, applyDateRange } from "../dateRange.js";
import { FiltersArraySchema, filtersArrayToRecord, optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    entity: z.enum(ENTITY_KEYS),
    filters: FiltersArraySchema.describe("Key/value filters, e.g. [{key:'status',value:'Pending'}]."),
    firmFilter: optionalNullable(z.string()),
    ...DateRangeFields,
    limit: defaultedNullable(z.number().int().min(1).max(50), 20),
  })
  .strict();

registerTool({
  name: "list_entities",
  description:
    "Lists actual records for an entity (e.g. purchase indents, purchase lifts, order " +
    "receipts, payment requests), with the entity's default columns. Use this for 'list/show " +
    "me the...' questions and as the data source for generate_report — count_where/sum_where " +
    "only return aggregates, not rows.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const config = getEntityConfig(args.entity);
    if (!config || !ctx.scope.systems.has(config.system)) {
      return { error: "Unknown or inaccessible entity.", rowCount: 0, truncated: false };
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
    if (firms.length === 0) return { items: [], rowCount: 0, truncated: false, note: "No firm access." };

    const filterWhere = compileFilters(config, filtersArrayToRecord(args.filters));
    const dateApplied = applyDateRange(config, filterWhere, args);
    if (!dateApplied.ok) return { error: dateApplied.error, rowCount: 0, truncated: false };
    const where = applyFirmScope(config.model, config.firmField, firms as never, ctx.scope.scopeHash, filterWhere);
    const erp = ctx.erp as unknown as Record<string, unknown>;

    const { rows, truncated } = await findManyScoped(asDelegate(erp[config.delegateKey]), config.model, where, ctx.scope.scopeHash, {
      select: config.defaultSelect,
      orderBy: config.dateColumn ? { [config.dateColumn]: "desc" } : undefined,
      take: args.limit,
    });

    return { items: rows, rowCount: rows.length, truncated, dateRange: dateApplied.dateRange };
  },
});
