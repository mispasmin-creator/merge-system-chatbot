import { z } from "zod";
import { registerTool } from "../registry.js";
import { ENTITY_KEYS, getEntityConfig, compileFilters } from "../entityAllowlist.js";
import { applyFirmScope } from "../../scope/firmScope.js";
import { asDelegate, groupByScoped } from "../../repos/base.repo.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { FiltersArraySchema, filtersArrayToRecord, optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    entity: z.enum(ENTITY_KEYS),
    dimension: z.string().describe("Which column to rank by, e.g. 'vendorName' or 'partyName'."),
    metric: z.string().describe("Which summable numeric column to rank on, e.g. 'amount'."),
    n: defaultedNullable(z.number().int().min(1).max(20), 10),
    filters: FiltersArraySchema.describe("Key/value filters, e.g. [{key:'status',value:'Pending'}]."),
    firmFilter: optionalNullable(z.string()),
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
      return { error: `"${args.dimension}" is not a groupable column for ${args.entity}.`, rowCount: 0, truncated: false };
    }
    if (!config.summableColumns.includes(args.metric)) {
      return { error: `"${args.metric}" is not a summable column for ${args.entity}.`, rowCount: 0, truncated: false };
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
    const where = applyFirmScope(config.model, config.firmField, firms as never, ctx.scope.scopeHash, filterWhere);
    const erp = ctx.erp as unknown as Record<string, unknown>;

    const rows = (await groupByScoped(asDelegate(erp[config.delegateKey]), config.model, where, ctx.scope.scopeHash, {
      by: [args.dimension],
      _sum: { [args.metric]: true },
      orderBy: { _sum: { [args.metric]: "desc" } },
      take: args.n,
    })) as Array<Record<string, unknown>>;

    return { rankings: rows, rowCount: rows.length, truncated: false };
  },
});
