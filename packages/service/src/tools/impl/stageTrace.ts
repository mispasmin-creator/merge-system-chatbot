/**
 * The "kahan ruka hai" tool: given a business ID already known to be in scope
 * (callers should chain resolve_entity → stage_trace), walks its full stage
 * chain and reports which stages are done, which are pending, and when each
 * completed stage actually advanced (createdAt of the satellite row — see
 * repos/purchase.repo.ts's doc comment on frontier_marker semantics).
 *
 * Firm scoping for THIS tool is enforced by first re-resolving the indent
 * through a firm-scoped query (not by trusting the numeric id alone) — an id
 * the caller doesn't have firm access to must trace as not_found, exactly
 * like resolve_entity.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { applyFirmScope } from "../../scope/firmScope.js";
import { asDelegate, findManyScoped } from "../../repos/base.repo.js";
import { purchaseIndentStageTrace } from "../../repos/purchase.repo.js";

const ArgsSchema = z
  .object({
    indentBusinessId: z
      .string()
      .min(2)
      .max(40)
      .describe("The purchase indent's business ID, e.g. RI-001 (from resolve_entity)."),
  })
  .strict();

registerTool({
  name: "stage_trace",
  description:
    "Traces a single purchase indent's full approval chain: which stages are complete, " +
    "which are pending, and when each completed stage actually advanced. Use after " +
    "resolve_entity has confirmed the ID is in scope, or pass the indent's business ID " +
    "directly (e.g. RI-001) — this tool re-verifies firm access itself either way.",
  argsSchema: ArgsSchema,
  systems: ["purchase"],
  requiresAnyPage: ["purchase:Indent"],
  async handler(args, ctx) {
    const firms = ctx.scope.pageFirms.get("purchase:Indent");
    if (!firms || firms.size === 0) {
      return { found: false, reason: "not_found", rowCount: 0, truncated: false };
    }

    const where = applyFirmScope("PurchaseIndent", "firmName", firms, ctx.scope.scopeHash, {
      indentId: args.indentBusinessId,
    });

    const { rows } = await findManyScoped(
      asDelegate(ctx.erp.purchaseIndent),
      "PurchaseIndent",
      where,
      ctx.scope.scopeHash,
      { select: ["id", "indentId", "firmName"], take: 1 }
    );

    const match = rows[0] as { id: number; indentId: string; firmName: string } | undefined;
    if (!match) {
      return { found: false, reason: "not_found", rowCount: 0, truncated: false };
    }

    const steps = await purchaseIndentStageTrace(ctx.erp, match.id);
    const pendingStage = steps.find((s) => !s.completed);

    return {
      found: true,
      indentBusinessId: match.indentId,
      firmName: match.firmName,
      steps,
      currentlyStuckAt: pendingStage?.label ?? "Complete",
      rowCount: steps.length,
      truncated: false,
    };
  },
});
