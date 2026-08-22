/**
 * Real-DB integration test for count_where/sum_where/top_n against seeded
 * purchase_indent rows across two firms (Purab: RI-001 Alumina 100, RI-002
 * Silica 50; Pmmpl: RI-003 Alumina 75). Proves the Prisma groupBy/aggregate
 * shapes actually work and firm-scope correctly, not just typecheck.
 */
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { PrismaClient } from "../../generated/erp-client/index.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import "../../src/tools/impl/countWhere.js";
import "../../src/tools/impl/sumWhere.js";
import "../../src/tools/impl/topN.js";
import { getTool } from "../../src/tools/registry.js";
import type { Scope } from "../../src/scope/resolveScope.js";
import type { ToolContext } from "../../src/tools/execute.js";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  `postgresql://${process.env.USER}@localhost:5432/chatbot_erp_test5?schema=public`;

let prisma: PrismaClient;
let dbAvailable = true;

beforeAll(async () => {
  try {
    const pool = new Pool({ connectionString: TEST_DB_URL });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    await prisma.$queryRawUnsafe("SELECT 1");
  } catch {
    dbAvailable = false;
  }
});

afterAll(async () => {
  await prisma?.$disconnect();
});

function scopeFor(firms: string[]): Scope {
  return {
    loginId: 1,
    username: "test",
    isAdmin: false,
    isViewOnly: false,
    systems: new Set(["purchase"]),
    pages: new Set(["purchase:Indent"]),
    firms: new Set(firms as never),
    pageFirms: new Map([["purchase:Indent", new Set(firms as never)]]),
    scopeHash: "test-hash",
    ambiguousPageGrants: [],
  };
}

function ctxFor(scope: Scope): ToolContext {
  return {
    scope,
    erp: prisma,
    chat: {} as never,
    redis: null,
    erpApiConfig: { baseUrl: "http://unused", serviceToken: "unused" },
    resultSets: new Map(),
    requestId: "test",
  };
}

describe("count_where — real DB", () => {
  test("Purab-scoped caller counts only Purab's 2 indents, never Pmmpl's", async () => {
    if (!dbAvailable) {
      console.warn("SKIPPED: no test database reachable at", TEST_DB_URL);
      return;
    }
    const scope = scopeFor(["Purab"]);
    const result = (await getTool("count_where")!.handler({ entity: "purchase_indent", filters: [] }, ctxFor(scope))) as { count: number };
    expect(result.count).toBe(2);
  });

  test("groupBy material returns per-material counts within scope", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor(["Purab", "Pmmpl"]);
    const result = (await getTool("count_where")!.handler(
      { entity: "purchase_indent", filters: [], groupBy: "material" },
      ctxFor(scope)
    )) as { groups: Array<{ material: string; _count: { _all: number } }> };
    const alumina = result.groups.find((g) => g.material === "Alumina Cement");
    expect(alumina?._count._all).toBe(2); // RI-001 (Purab) + RI-003 (Pmmpl)
  });

  test("zero firm access returns count 0, never all rows", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor([]);
    const result = (await getTool("count_where")!.handler({ entity: "purchase_indent", filters: [] }, ctxFor(scope))) as { count: number };
    expect(result.count).toBe(0);
  });
});

describe("sum_where — real DB, real SQL SUM via aggregate()", () => {
  test("Purab-scoped sum of quantity is 150 (100+50), excluding Pmmpl's 75", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor(["Purab"]);
    const result = (await getTool("sum_where")!.handler(
      { entity: "purchase_indent", metric: "quantity", filters: [] },
      ctxFor(scope)
    )) as { sum: number };
    expect(result.sum).toBe(150);
  });

  test("both-firms sum of quantity is 225 (100+50+75)", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor(["Purab", "Pmmpl"]);
    const result = (await getTool("sum_where")!.handler(
      { entity: "purchase_indent", metric: "quantity", filters: [] },
      ctxFor(scope)
    )) as { sum: number };
    expect(result.sum).toBe(225);
  });

  test("grouped sum by material, both firms: Alumina=175 (100+75), Silica=50", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor(["Purab", "Pmmpl"]);
    const result = (await getTool("sum_where")!.handler(
      { entity: "purchase_indent", metric: "quantity", filters: [], groupBy: "material" },
      ctxFor(scope)
    )) as { groups: Array<{ material: string; _sum: { quantity: number } }> };
    const alumina = result.groups.find((g) => g.material === "Alumina Cement");
    const silica = result.groups.find((g) => g.material === "Silica Sand");
    expect(alumina?._sum.quantity).toBe(175);
    expect(silica?._sum.quantity).toBe(50);
  });
});

describe("top_n — real DB", () => {
  test("ranks materials by total quantity, both firms — Alumina (175) above Silica (50)", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor(["Purab", "Pmmpl"]);
    const result = (await getTool("top_n")!.handler(
      { entity: "purchase_indent", dimension: "material", metric: "quantity", n: 5, filters: [] },
      ctxFor(scope)
    )) as { rankings: Array<{ material: string; _sum: { quantity: number } }> };
    expect(result.rankings[0]?.material).toBe("Alumina Cement");
    expect(result.rankings[0]?._sum.quantity).toBe(175);
  });

  test("firm-scoped ranking excludes out-of-scope firm's contribution", async () => {
    if (!dbAvailable) return;
    const scope = scopeFor(["Purab"]);
    const result = (await getTool("top_n")!.handler(
      { entity: "purchase_indent", dimension: "material", metric: "quantity", n: 5, filters: [] },
      ctxFor(scope)
    )) as { rankings: Array<{ material: string; _sum: { quantity: number } }> };
    const alumina = result.rankings.find((r) => r.material === "Alumina Cement");
    expect(alumina?._sum.quantity).toBe(100); // Purab's RI-001 only, NOT +75 from Pmmpl's RI-003
  });
});
