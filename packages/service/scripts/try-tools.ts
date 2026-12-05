/**
 * Runs chosen tools directly against the configured ERP database (no OpenAI), as an admin and as
 * a single-firm user, and prints the results. For checking a new or changed tool on real data:
 *   bun --env-file=../../.env scripts/try-tools.ts
 * Uses ERP_DATABASE_URL_RO, so it is read-only like the service.
 */
import "../src/tools/impl/index.js";
import { getTool } from "../src/tools/registry.js";
import { resolveScope, type Scope } from "../src/scope/resolveScope.js";
import { getErpClient, disconnectErpClient } from "../src/db/erp.client.js";
import type { ToolContext } from "../src/tools/execute.js";

const erp = getErpClient(process.env.ERP_DATABASE_URL_RO!);

function ctxFor(scope: Scope): ToolContext {
  return {
    scope,
    erp,
    chat: {} as never,
    redis: null,
    erpApiConfig: { baseUrl: "http://unused", serviceToken: "" },
    resultSets: new Map(),
    requestId: "try-tools",
  };
}

const admin = resolveScope({ id: 1, username: "try-admin", role: "admin", page_access: null, firm_name: "all", name: null });
const purabOnly = resolveScope({
  id: 2,
  username: "try-purab",
  role: "user",
  page_access: JSON.stringify({
    Indent: { firms: ["Purab"] },
    Lift: { firms: ["Purab"] },
    "New Order": { firms: ["Purab"] },
    "dispatch planning": { firms: ["Purab"] },
  }),
  firm_name: "Purab",
  name: null,
});

const calls: Array<[string, string, Scope, unknown]> = [
  ["admin", "pending_by_stage", admin, { process: "purchase_indent" }],
  ["admin", "pending_by_stage", admin, { process: "purchase_lift" }],
  ["admin", "pending_by_stage", admin, { process: "order" }],
  ["admin", "pending_by_stage", admin, { process: "order_dispatch" }],
  ["admin", "pending_items", admin, { process: "order_dispatch", stage: "fullkitting", limit: 3 }],
  ["admin", "pending_items", admin, { process: "purchase_lift", stage: "lab", limit: 2 }],
  ["admin", "business_summary", admin, { period: "last_month" }],
  ["purab", "business_summary", purabOnly, { period: "last_month" }],
  ["purab", "pending_by_stage", purabOnly, { process: "order", firmFilter: "Rkl" }],
];

for (const [who, name, scope, args] of calls) {
  const tool = getTool(name)!;
  const parsed = tool.argsSchema.parse(args);
  const t0 = performance.now();
  const out = await tool.handler(parsed, ctxFor(scope));
  console.log(`\n## ${who} ${name} ${JSON.stringify(args)}  (${Math.round(performance.now() - t0)} ms)`);
  console.log(JSON.stringify(out, null, 1).slice(0, 1800));
}
await disconnectErpClient();
