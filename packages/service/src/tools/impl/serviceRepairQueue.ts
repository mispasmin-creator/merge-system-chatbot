import { z } from "zod";
import { registerTool } from "../registry.js";
import { FirmNotInScopeError } from "../../scope/resolveScope.js";
import { listServiceRepairQueue, type ServiceRepairDomain } from "../../repos/serviceRepair.repo.js";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const DOMAIN_SYSTEM: Record<ServiceRepairDomain, string> = {
  services: "services",
  repair: "repair",
  utility: "services", // ServiceUtility lives under the services system's pages
};

const ArgsSchema = z
  .object({
    domain: z.enum(["services", "repair", "utility"]),
    status: optionalNullable(z.string().max(40)),
    firmFilter: optionalNullable(z.string()),
    limit: defaultedNullable(z.number().int().min(1).max(50), 20),
  })
  .strict();

registerTool({
  name: "service_repair_queue",
  description:
    "Lists service jobs, repair tasks, or utility bills, optionally filtered by status. " +
    "The persisted status is authoritative (Service Created, Work Started, Work Completed, " +
    "Bill Received, Payment Pending, Tally Pending, Completed for services; Pending/Complete " +
    "for repair).",
  argsSchema: ArgsSchema,
  systems: ["services", "repair"],
  async handler(args, ctx) {
    const sysKey = DOMAIN_SYSTEM[args.domain];
    const unioned = new Set<string>();
    for (const p of ctx.scope.pages) {
      if (!p.startsWith(`${sysKey}:`)) continue;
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
      return { items: [], rowCount: 0, truncated: false, note: `No ${sysKey} firm access.` };
    }

    const { rows, truncated } = await listServiceRepairQueue(
      ctx.erp,
      args.domain,
      firms as never,
      ctx.scope.scopeHash,
      args.status,
      args.limit
    );

    return { items: rows, rowCount: rows.length, truncated };
  },
});
