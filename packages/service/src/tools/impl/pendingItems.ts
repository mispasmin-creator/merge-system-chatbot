/**
 * The drill-down for pending_by_stage — lists the actual records stuck at a
 * given stage, firm-scoped, capped and paginated via base.repo.ts's standard
 * take/cursor mechanism (max 200, default 50 — see repos/base.repo.ts).
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { purchaseIndentsPendingAtStage, PURCHASE_INDENT_STAGES } from "../../repos/purchase.repo.js";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const STAGE_KEYS = PURCHASE_INDENT_STAGES.map((s) => s.key) as [string, ...string[]];

const ArgsSchema = z
  .object({
    system: z.enum(["purchase"]),
    stage: z.enum(STAGE_KEYS).describe("One of the stage keys returned by pending_by_stage."),
    firmFilter: optionalNullable(z.string()),
    limit: defaultedNullable(z.number().int().min(1).max(50), 20),
  })
  .strict();

registerTool({
  name: "pending_items",
  description:
    "Lists the actual records currently pending at a specific stage (from pending_by_stage). " +
    "Use this after pending_by_stage to show the user which specific indents/orders/etc. are stuck.",
  argsSchema: ArgsSchema,
  systems: ["purchase"],
  async handler(args, ctx) {
    const allPurchasePages = [...ctx.scope.pages].filter((p) => p.startsWith("purchase:"));
    const unioned = new Set<string>();
    for (const p of allPurchasePages) {
      for (const f of ctx.scope.pageFirms.get(p) ?? []) unioned.add(f);
    }

    let firms = [...unioned];
    if (args.firmFilter) {
      const resolved = firms.find((f) => f.toLowerCase() === args.firmFilter!.toLowerCase());
      if (!resolved) {
        return { error: new FirmNotInScopeError(args.firmFilter).message, rowCount: 0, truncated: false };
      }
      firms = [resolved];
    }

    if (firms.length === 0) {
      return { items: [], rowCount: 0, truncated: false, note: "No purchase firm access." };
    }

    const { rows, truncated } = await purchaseIndentsPendingAtStage(
      ctx.erp,
      args.stage as never,
      firms as never,
      ctx.scope.scopeHash,
      args.limit
    );

    return { items: rows, rowCount: rows.length, truncated };
  },
});
