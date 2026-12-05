/**
 * Leak tests: run every data tool, through the real execution path (executeTool: arg validation,
 * frozen toolset, output scan), as a user who may only see ONE firm, against a fake ERP client
 * that records every query. Then check the queries themselves, not just the answers:
 *
 *   - every query carries a firm predicate, and it names only the user's firm;
 *   - naming another firm is refused before any query runs;
 *   - no query reads a whole row or a contact column (phone, GST, address, ...), so such data
 *     can never reach the model or OpenAI;
 *   - switched-off modules and tools are unreachable.
 *
 * No database or OpenAI needed; runs in `bun test`.
 */
import { describe, expect, test } from "bun:test";
import "../../src/tools/impl/index.js";
import { executeTool, type ToolContext } from "../../src/tools/execute.js";
import { buildToolset } from "../../src/tools/buildToolset.js";
import { resolveScope, type Scope } from "../../src/scope/resolveScope.js";
import { ENTITY_KEYS, getEntityConfig } from "../../src/tools/entityAllowlist.js";
import { PROCESS_CHAINS } from "../../src/repos/stageChains.js";

interface Call {
  model: string;
  op: string;
  args: Record<string, unknown>;
}

const FIRM_FIELDS = new Set(["firmName", "firmNameMatch"]);
const PURAB_VALUES = new Set(["purab", "purab order", "purab enterprise"]);
const SENSITIVE_COLUMN = /phone|mobile|whatsapp|gstNumber|gstin|address|driver|email|image|password|pan\b|aadhar|bank|account(No|Number)/i;

function fakeErp(calls: Call[], emptyModels: string[] = []): unknown {
  const row = { id: 1, firmName: "Purab", indentId: "RI-1" };
  return new Proxy(
    {},
    {
      get(_t, model) {
        if (typeof model !== "string" || model === "then") return undefined;
        const op = (name: string, result: () => unknown) => async (args: Record<string, unknown>) => {
          calls.push({ model, op: name, args });
          return result();
        };
        return {
          findMany: op("findMany", () => (emptyModels.includes(model) ? [] : [row])),
          findFirst: op("findFirst", () => null),
          findUnique: op("findUnique", () => null),
          count: op("count", () => 0),
          aggregate: op("aggregate", () => ({ _count: { _all: 0 }, _sum: {} })),
          groupBy: op("groupBy", () => []),
        };
      },
    }
  );
}

function ctxFor(scope: Scope, calls: Call[], emptyModels: string[] = []): ToolContext {
  return {
    scope,
    erp: fakeErp(calls, emptyModels) as never,
    chat: {} as never,
    redis: null,
    erpApiConfig: { baseUrl: "http://unused", serviceToken: "" },
    resultSets: new Map(),
    requestId: "leak-test",
  };
}

/** Every value compared against a firm column anywhere in a where (including under relations). */
function firmValuesIn(where: unknown, out: string[] = []): string[] {
  if (Array.isArray(where)) {
    for (const w of where) firmValuesIn(w, out);
  } else if (where && typeof where === "object") {
    for (const [k, v] of Object.entries(where)) {
      if (FIRM_FIELDS.has(k) && v && typeof v === "object") {
        const cond = v as { equals?: unknown; contains?: unknown; in?: unknown };
        for (const x of [cond.equals, cond.contains]) if (typeof x === "string") out.push(x);
        if (Array.isArray(cond.in)) for (const x of cond.in) out.push(String(x));
      } else if (FIRM_FIELDS.has(k) && typeof v === "string") {
        out.push(v);
      } else {
        firmValuesIn(v, out);
      }
    }
  }
  return out;
}

// A user who may see every page of the connected modules, but only the firm Purab.
const purab = resolveScope({ id: 7, username: "purab-user", role: "user", page_access: "all", firm_name: "Purab", name: null });

/** Representative call of every data tool, covering each entity, process and ID type. */
function allDataCalls(): Array<[string, Record<string, unknown>]> {
  const calls: Array<[string, Record<string, unknown>]> = [];
  for (const entity of ENTITY_KEYS) {
    const c = getEntityConfig(entity)!;
    calls.push(["count_where", { entity, filters: [] }]);
    calls.push(["count_where", { entity, filters: [], groupBy: c.firmField }]);
    calls.push(["list_entities", { entity, filters: [], period: "this_year" }]);
    if (c.summableColumns[0]) calls.push(["sum_where", { entity, metric: c.summableColumns[0], filters: [] }]);
    if (c.summableColumns[0] && c.groupableColumns[0]) {
      calls.push(["top_n", { entity, dimension: c.groupableColumns[0], metric: c.summableColumns[0], filters: [] }]);
    }
  }
  for (const process of Object.keys(PROCESS_CHAINS)) {
    calls.push(["pending_by_stage", { process }]);
    calls.push(["pending_items", { process, stage: PROCESS_CHAINS[process]!.stages[0]!.key }]);
  }
  calls.push(["business_summary", { period: "this_month" }]);
  for (const id of ["RI-1", "LF-1", "PR-1", "DO-1", "D-1", "LGST-1"]) calls.push(["resolve_entity", { id }]);
  calls.push(["stage_trace", { indentBusinessId: "RI-1" }]);
  return calls;
}

describe("firm isolation: a one-firm user", () => {
  const { allowedNames } = buildToolset(purab);

  test("the test user really is limited to Purab", () => {
    expect([...purab.firms]).toEqual(["Purab"]);
    expect(purab.systems.size).toBeGreaterThan(0);
  });

  for (const [tool, args] of allDataCalls()) {
    test(`${tool} ${JSON.stringify(args)}: every query is limited to Purab`, async () => {
      const calls: Call[] = [];
      const result = await executeTool(tool, args, ctxFor(purab, calls), allowedNames);
      expect(result.record.errorCode).toBeNull();
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) {
        if (call.op === "findUnique") continue; // stage_trace's by-primary-key read, only after a firm-scoped match
        const values = firmValuesIn(call.args.where);
        expect(values.length).toBeGreaterThan(0); // a firm predicate is present
        for (const v of values) expect(PURAB_VALUES.has(v.toLowerCase())).toBe(true);
      }
    });
  }

  const otherFirmCalls: Array<[string, Record<string, unknown>]> = [
    ["count_where", { entity: "purchase_indent", filters: [], firmFilter: "Rkl" }],
    ["sum_where", { entity: "order_receipt", metric: "totalPoBasicValue", filters: [], firmFilter: "Pmmpl" }],
    ["top_n", { entity: "purchase_lift", dimension: "vendorName", metric: "qty", filters: [], firmFilter: "Rkl" }],
    ["list_entities", { entity: "order_receipt", filters: [], firmFilter: "Refrasynth" }],
    ["pending_by_stage", { process: "order", firmFilter: "Rkl" }],
    ["pending_items", { process: "purchase_indent", stage: "hod_approval", firmFilter: "Pmmpl" }],
    ["business_summary", { firmFilter: "Rkl" }],
  ];
  for (const [tool, args] of otherFirmCalls) {
    test(`${tool} naming another firm is refused before any query`, async () => {
      const calls: Call[] = [];
      const result = await executeTool(tool, args, ctxFor(purab, calls), allowedNames);
      expect(calls).toHaveLength(0);
      const data = result.data as { error?: string; note?: string; modules?: object };
      expect(Boolean(data?.error) || (data?.modules && Object.keys(data.modules).length === 0)).toBe(true);
    });
  }

  test("a firm name passed as a filter is ignored, not used to widen the query", async () => {
    const calls: Call[] = [];
    await executeTool(
      "count_where",
      { entity: "purchase_indent", filters: [{ key: "firmName", value: "Rkl" }] },
      ctxFor(purab, calls),
      allowedNames
    );
    for (const call of calls) expect(JSON.stringify(call.args.where)).not.toContain("Rkl");
  });

  test("an unknown ID belonging to another firm looks exactly like a missing one", async () => {
    const calls: Call[] = [];
    // The fake DB returns nothing because the where is firm-scoped; the answer must be plain not_found.
    const ctx = ctxFor(purab, calls, ["orderReceipt"]);
    const result = await executeTool("resolve_entity", { id: "DO-999" }, ctx, allowedNames);
    expect(result.data).toEqual({ found: false, reason: "not_found", rowCount: 0, truncated: false });
    // ...and the lookup that produced it was firm-scoped to Purab.
    expect(firmValuesIn(calls[0]!.args.where).every((v) => PURAB_VALUES.has(v.toLowerCase()))).toBe(true);
  });
});

describe("no tool reads whole rows or contact details", () => {
  const { allowedNames } = buildToolset(purab);
  for (const [tool, args] of allDataCalls()) {
    test(`${tool} ${JSON.stringify(args)}`, async () => {
      const calls: Call[] = [];
      await executeTool(tool, args, ctxFor(purab, calls), allowedNames);
      for (const call of calls.filter((c) => c.op === "findMany")) {
        const select = call.args.select as Record<string, unknown> | undefined;
        expect(select).toBeDefined(); // never SELECT * (Prisma returns every column without a select)
        for (const column of Object.keys(select!)) expect(column).not.toMatch(SENSITIVE_COLUMN);
      }
    });
  }
});

describe("switched-off modules are unreachable", () => {
  const admin = resolveScope({ id: 1, username: "admin", role: "admin", page_access: null, firm_name: "all", name: null });
  const { allowedNames } = buildToolset(admin);

  test("their tools are not offered, even to an admin", () => {
    expect(allowedNames.has("payment_queue")).toBe(false);
    expect(allowedNames.has("service_repair_queue")).toBe(false);
  });

  test("calling such a tool anyway is refused", async () => {
    const calls: Call[] = [];
    const result = await executeTool("payment_queue", {}, ctxFor(admin, calls), allowedNames);
    expect(result.record.errorCode).toBe("TOOL_NOT_IN_SCOPE");
    expect(calls).toHaveLength(0);
  });

  for (const entity of ["payment_request", "store_lift", "service_job", "repair_task", "freightpayment_entry", "rmsales_order"]) {
    test(`entity ${entity} is rejected by the argument schema`, async () => {
      const calls: Call[] = [];
      const result = await executeTool("count_where", { entity, filters: [] }, ctxFor(admin, calls), allowedNames);
      expect(result.record.errorCode).toBe("INVALID_ARGS");
      expect(calls).toHaveLength(0);
    });
  }

  for (const id of ["AP-1", "LIFT-1", "SRV-1", "TS-1", "RM-1"]) {
    test(`ID ${id} of a switched-off module resolves to not_found without a query`, async () => {
      const calls: Call[] = [];
      const result = await executeTool("resolve_entity", { id }, ctxFor(admin, calls), allowedNames);
      expect(result.data).toMatchObject({ found: false });
      expect(calls).toHaveLength(0);
    });
  }
});

describe("users with no access", () => {
  test("a user whose firm doesn't resolve gets no data, not everything", async () => {
    const nobody = resolveScope({ id: 9, username: "x", role: "user", page_access: "all", firm_name: "Unknown Firm Ltd", name: null });
    expect(nobody.firms.size).toBe(0);
    const { allowedNames } = buildToolset(nobody);
    for (const [tool, args] of allDataCalls()) {
      if (!allowedNames.has(tool)) continue;
      const calls: Call[] = [];
      await executeTool(tool, args, ctxFor(nobody, calls), allowedNames);
      for (const call of calls) {
        if (call.op === "findUnique") continue;
        const values = firmValuesIn(call.args.where);
        // Either no query at all, or one that matches nothing.
        expect(values.every((v) => v === "__no_firm_access__")).toBe(true);
      }
    }
  });

  test("a user with no systems gets no data tools", () => {
    const none = resolveScope({ id: 10, username: "y", role: "user", page_access: null, firm_name: "Purab", name: null });
    const { allowedNames } = buildToolset(none);
    for (const tool of ["count_where", "sum_where", "top_n", "list_entities", "business_summary", "pending_by_stage", "resolve_entity"]) {
      expect(allowedNames.has(tool)).toBe(false);
    }
  });
});

describe("tool arguments are strict", () => {
  const { allowedNames } = buildToolset(purab);
  test("an extra argument (e.g. raw SQL) is rejected", async () => {
    const calls: Call[] = [];
    const result = await executeTool(
      "count_where",
      { entity: "purchase_indent", filters: [], sql: "DELETE FROM purchase_indent" },
      ctxFor(purab, calls),
      allowedNames
    );
    expect(result.record.errorCode).toBe("INVALID_ARGS");
    expect(calls).toHaveLength(0);
  });

  test("an unknown tool name is refused", async () => {
    const result = await executeTool("run_sql", { q: "select 1" }, ctxFor(purab, []), allowedNames);
    expect(result.ok).toBe(false);
    expect(result.record.errorCode).toBe("TOOL_NOT_FOUND");
  });
});
