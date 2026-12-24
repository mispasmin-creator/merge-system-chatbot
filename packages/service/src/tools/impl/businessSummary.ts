/**
 * One-call business summary across the connected modules the caller can see: record counts and
 * key totals for a period, plus what is pending right now. Before this tool, "summary of this
 * month" made the model chain 6-10 count/sum calls and stitch the figures together, and the
 * grounding check regularly rejected the result. Here every figure comes from one tool result,
 * already labelled, so the answer can quote it directly.
 *
 * Firm-scoped per module (firmsForSystem); modules the caller can't see are simply absent.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { compileFilters, getEntityConfig } from "../entityAllowlist.js";
import { applyFirmScope } from "../../scope/firmScope.js";
import { asDelegate, aggregateScoped } from "../../repos/base.repo.js";
import { DateRangeFields, applyDateRange, type Period } from "../dateRange.js";
import { firmsForSystem } from "../firmsForSystem.js";
import { optionalNullable } from "../openAiSafeTypes.js";
import { PROCESS_CHAINS, pendingByStage } from "../../repos/stageChains.js";
import type { CanonicalFirm } from "../../scope/firmAliases.js";
import type { ToolContext } from "../execute.js";

interface SummaryMetric {
  entity: string;
  label: string;
  sums: Array<{ column: string; label: string }>;
}

/** What the summary reports per module. Labels are what the model should quote. */
const SUMMARY_METRICS: Record<string, SummaryMetric[]> = {
  purchase: [
    { entity: "purchase_indent", label: "Purchase indents raised", sums: [{ column: "quantity", label: "Indent quantity" }] },
    { entity: "purchase_lift", label: "Purchase lifts", sums: [{ column: "qty", label: "Lifted quantity" }] },
  ],
  order: [
    {
      entity: "order_receipt",
      label: "Sales orders received",
      sums: [
        { column: "totalPoBasicValue", label: "Order value (PO basic)" },
        { column: "quantity", label: "Order quantity" },
      ],
    },
  ],
  production: [
    { entity: "production_order", label: "Production orders", sums: [{ column: "orderQuantity", label: "Production order quantity" }] },
  ],
  inventory: [{ entity: "inventory_stock_adjustment", label: "Stock adjustments", sums: [] }],
};

/** Pending snapshots (not period-bound) included per module. */
const SUMMARY_PENDING: Record<string, string[]> = {
  purchase: ["purchase_indent", "purchase_lift"],
  order: ["order", "order_dispatch"],
};

const ArgsSchema = z
  .object({
    ...DateRangeFields,
    firmFilter: optionalNullable(z.string()).describe("Optional: one firm the caller has access to."),
  })
  .strict();

registerTool({
  name: "business_summary",
  description:
    "One-call overview across every module the user can see (Purchase, Order, Production, " +
    "Inventory): counts and totals for a period, plus pending work right now. Use this for " +
    "'summary', 'overview', 'kya chal raha hai', 'business ka haal' or any question spanning " +
    "several modules. Defaults to this month when no period is given.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const dateArgs = {
      period: (args.period ?? (args.dateFrom || args.dateTo ? undefined : "this_month")) as Period | undefined,
      dateFrom: args.dateFrom ?? undefined,
      dateTo: args.dateTo ?? undefined,
    };

    const modules: Record<string, unknown> = {};
    let dateRange: { from: string; to: string } | undefined;

    for (const [system, metrics] of Object.entries(SUMMARY_METRICS)) {
      const firms = firmsForSystem(ctx.scope, system, args.firmFilter);
      if (!firms.ok) continue; // the named firm isn't granted in this module: leave the module out
      if (firms.firms.length === 0) continue; // module not visible to this user

      const figures: Array<Record<string, unknown>> = [];
      for (const metric of metrics) {
        const result = await summarizeEntity(ctx, metric, firms.firms, dateArgs);
        if ("error" in result) return { error: result.error, rowCount: 0, truncated: false };
        dateRange ??= result.dateRange;
        figures.push(result.figure);
      }

      const pending: Array<Record<string, unknown>> = [];
      for (const processKey of SUMMARY_PENDING[system] ?? []) {
        const chain = PROCESS_CHAINS[processKey]!;
        const stages = await pendingByStage(ctx.erp, chain, firms.firms, ctx.scope.scopeHash);
        const busiest = stages.reduce((a, b) => (b.pendingCount > a.pendingCount ? b : a), stages[0]!);
        pending.push({
          process: chain.label,
          totalPendingNow: stages.reduce((n, s) => n + s.pendingCount, 0),
          mostPendingAtStage: busiest.pendingCount > 0 ? `${busiest.label} (${busiest.pendingCount})` : "none",
        });
      }

      modules[system] = { firms: firms.firms, periodFigures: figures, ...(pending.length ? { pendingNow: pending } : {}) };
    }

    if (Object.keys(modules).length === 0) {
      return {
        modules: {},
        rowCount: 0,
        truncated: false,
        note: args.firmFilter ? `No access to firm "${args.firmFilter}" in any connected module.` : "No access to any connected module.",
      };
    }
    return { dateRange, modules, rowCount: Object.keys(modules).length, truncated: false };
  },
});

async function summarizeEntity(
  ctx: ToolContext,
  metric: SummaryMetric,
  firms: CanonicalFirm[],
  dateArgs: { period?: Period; dateFrom?: string; dateTo?: string }
): Promise<{ figure: Record<string, unknown>; dateRange?: { from: string; to: string } } | { error: string }> {
  const config = getEntityConfig(metric.entity);
  if (!config) return { figure: { metric: metric.label, note: "not connected" } };

  const filterWhere = compileFilters(config, {});
  const dated = applyDateRange(config, filterWhere, dateArgs);
  if (!dated.ok) return { error: dated.error };

  const where = applyFirmScope(config.model, config.firmField, firms, ctx.scope.scopeHash, filterWhere);
  const sumSpec: Record<string, true> = {};
  for (const s of metric.sums) sumSpec[s.column] = true;

  const result = (await aggregateScoped(
    asDelegate((ctx.erp as unknown as Record<string, unknown>)[config.delegateKey]),
    config.model,
    where,
    ctx.scope.scopeHash,
    { _count: { _all: true }, ...(metric.sums.length ? { _sum: sumSpec } : {}) }
  )) as { _count: { _all: number }; _sum?: Record<string, number | null> };

  const figure: Record<string, unknown> = { metric: metric.label, count: result._count._all };
  for (const s of metric.sums) figure[s.label] = roundTo2(result._sum?.[s.column] ?? 0);
  return { figure, dateRange: dated.dateRange };
}

function roundTo2(n: number): number {
  return Math.round(n * 100) / 100;
}
