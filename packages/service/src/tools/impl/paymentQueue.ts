import { z } from "zod";
import { registerTool } from "../registry.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { listPaymentRequests, PAYMENT_STATUSES } from "../../repos/payment.repo.js";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    status: optionalNullable(z.enum(PAYMENT_STATUSES)).describe("Filter to one status in the payment workflow."),
    firmFilter: optionalNullable(z.string()),
    limit: defaultedNullable(z.number().int().min(1).max(50), 20),
  })
  .strict();

registerTool({
  name: "payment_queue",
  description:
    "Lists payment requests, optionally filtered by status (Draft, Submitted, Approved for " +
    "Funding, Channel Funded, Approved, Posted, Payment Completed, Rejected). Use for " +
    "'paisa kab aayega' / payment status questions.",
  argsSchema: ArgsSchema,
  systems: ["payment"],
  async handler(args, ctx) {
    const unioned = new Set<string>();
    for (const p of ctx.scope.pages) {
      if (!p.startsWith("payment:")) continue;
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
      return { items: [], rowCount: 0, truncated: false, note: "No payment firm access." };
    }

    const { rows, truncated } = await listPaymentRequests(
      ctx.erp,
      firms as never,
      ctx.scope.scopeHash,
      { status: args.status },
      args.limit
    );

    return { items: rows, rowCount: rows.length, truncated };
  },
});
