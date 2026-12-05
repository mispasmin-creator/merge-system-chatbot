/**
 * The drill-down for pending_by_stage: lists the actual records pending at one stage of a
 * workflow, oldest first, firm-scoped and capped. Columns are fixed per workflow
 * (repos/stageChains.ts itemSelect): identifiers, names, quantities and dates only.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { ALL_STAGE_KEYS, PROCESS_CHAINS, PROCESS_KEYS, pendingAtStage } from "../../repos/stageChains.js";
import { firmsForSystem } from "../firmsForSystem.js";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    process: z.enum(PROCESS_KEYS).describe("The workflow, as in pending_by_stage."),
    stage: z.enum(ALL_STAGE_KEYS).describe("A stageKey returned by pending_by_stage for this process."),
    firmFilter: optionalNullable(z.string()),
    limit: defaultedNullable(z.number().int().min(1).max(50), 20),
  })
  .strict();

registerTool({
  name: "pending_items",
  description:
    "Lists the actual records currently pending at one stage of a workflow (oldest first). Use " +
    "after pending_by_stage to show which indents, lifts, orders or dispatches are stuck.",
  argsSchema: ArgsSchema,
  systems: ["purchase", "order"],
  async handler(args, ctx) {
    const chain = PROCESS_CHAINS[args.process]!;
    const stage = chain.stages.find((s) => s.key === args.stage);
    if (!stage) {
      return {
        error: `"${args.stage}" is not a stage of ${args.process}. Use one of: ${chain.stages.map((s) => s.key).join(", ")}.`,
        rowCount: 0,
        truncated: false,
      };
    }
    if (!ctx.scope.systems.has(chain.system)) {
      return { error: `You don't have access to ${chain.label}.`, rowCount: 0, truncated: false };
    }
    const firms = firmsForSystem(ctx.scope, chain.system, args.firmFilter);
    if (!firms.ok) return { error: firms.error, rowCount: 0, truncated: false };
    if (firms.firms.length === 0) return { items: [], rowCount: 0, truncated: false, note: "No firm access for this module." };

    const { rows, truncated } = await pendingAtStage(ctx.erp, chain, stage, firms.firms, ctx.scope.scopeHash, args.limit);
    return { process: chain.key, stage: stage.label, items: rows, rowCount: rows.length, truncated };
  },
});
