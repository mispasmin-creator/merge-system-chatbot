/**
 * "Kitna pending hai" / "kahan ruka hai": for each stage of a workflow, how many records are
 * currently pending there. Covers purchase indents, purchase lifts, sales orders and order
 * dispatches; the stage rules live in repos/stageChains.ts. Firm-scoped automatically.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { PROCESS_CHAINS, PROCESS_KEYS, pendingByStage } from "../../repos/stageChains.js";
import { firmsForSystem } from "../firmsForSystem.js";
import { optionalNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    process: z
      .enum(PROCESS_KEYS)
      .describe(
        "Which workflow: purchase_indent (indent approval -> PO -> advance payment), purchase_lift " +
          "(material lifted: receipt, lab test, fullkitting), order (sales order: check PO, received " +
          "accounts, check delivery), order_dispatch (dispatch: accounts approval, logistic, load " +
          "material, wetman, invoice, fullkitting, TC)."
      ),
    firmFilter: optionalNullable(z.string()).describe(
      "Optional: narrow to one firm the caller already has access to. Omit to see all firms in scope."
    ),
  })
  .strict();

registerTool({
  name: "pending_by_stage",
  description:
    "Returns, for each stage of a workflow, how many records are currently PENDING at that " +
    "stage. Answers 'kitna pending hai', 'kahan ruka hai', 'what's stuck where'. For a general " +
    "'what is pending' question in purchase, call it for purchase_indent and purchase_lift; in " +
    "order, call it for order and order_dispatch. Firm-scoped to the caller's access automatically.",
  argsSchema: ArgsSchema,
  systems: ["purchase", "order"],
  async handler(args, ctx) {
    const chain = PROCESS_CHAINS[args.process]!;
    if (!ctx.scope.systems.has(chain.system)) {
      return { error: `You don't have access to ${chain.label}.`, rowCount: 0, truncated: false };
    }
    const firms = firmsForSystem(ctx.scope, chain.system, args.firmFilter);
    if (!firms.ok) return { error: firms.error, rowCount: 0, truncated: false };
    if (firms.firms.length === 0) {
      return { stages: [], rowCount: 0, truncated: false, note: "No firm access for this module." };
    }

    const stages = await pendingByStage(ctx.erp, chain, firms.firms, ctx.scope.scopeHash);
    return {
      process: chain.key,
      processLabel: chain.label,
      stages,
      totalPending: stages.reduce((n, s) => n + s.pendingCount, 0),
      rowCount: stages.length,
      truncated: false,
      firmsCovered: firms.firms,
    };
  },
});
