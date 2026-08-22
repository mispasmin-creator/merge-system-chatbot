/**
 * The highest-value tool in the catalog per CLAUDE.md's build order: answers
 * "kitna pending hai" / "what's in my queue" for a system. Phase 2 implements
 * the purchase indent chain; other systems are added the same way, one repo
 * function at a time, per CLAUDE.md's tool build order.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { firmsForPage, FirmNotInScopeError } from "../../scope/resolveScope.js";
import { purchaseIndentPendingByStage } from "../../repos/purchase.repo.js";
import { optionalNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    system: z.enum(["purchase"]).describe("Which system's pending queue to summarize. Only 'purchase' is implemented so far."),
    firmFilter: optionalNullable(z.string()).describe(
      "Optional: narrow to one firm the caller already has access to. Omit to see all firms in scope."
    ),
  })
  .strict();

registerTool({
  name: "pending_by_stage",
  description:
    "Returns, for each workflow stage in a system's approval chain, how many records are " +
    "currently PENDING that stage — i.e. they finished the previous stage but haven't finished " +
    "this one yet. This answers 'kitna pending hai' / 'what's stuck where' questions. " +
    "Firm-scoped to the caller's access automatically.",
  argsSchema: ArgsSchema,
  systems: ["purchase"],
  async handler(args, ctx) {
    let firms;
    try {
      // pending_by_stage is system-wide, so we union firms across every purchase page
      // the caller has, rather than requiring one specific page key.
      const allPurchasePages = [...ctx.scope.pages].filter((p) => p.startsWith("purchase:"));
      const unioned = new Set<string>();
      for (const p of allPurchasePages) {
        for (const f of ctx.scope.pageFirms.get(p) ?? []) unioned.add(f);
      }
      if (args.firmFilter) {
        const resolved = [...unioned].find((f) => f.toLowerCase() === args.firmFilter!.toLowerCase());
        if (!resolved) throw new FirmNotInScopeError(args.firmFilter);
        firms = [resolved];
      } else {
        firms = [...unioned];
      }
    } catch (err) {
      if (err instanceof FirmNotInScopeError) {
        return { error: err.message, rowCount: 0, truncated: false };
      }
      throw err;
    }

    if (firms.length === 0) {
      return { stages: [], rowCount: 0, truncated: false, note: "No purchase firm access." };
    }

    const stages = await purchaseIndentPendingByStage(
      ctx.erp as unknown as Parameters<typeof purchaseIndentPendingByStage>[0],
      firms as never,
      ctx.scope.scopeHash
    );

    return { stages, rowCount: stages.length, truncated: false, firmsCovered: firms };
  },
});
