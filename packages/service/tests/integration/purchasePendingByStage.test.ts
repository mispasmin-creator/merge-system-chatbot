/**
 * Integration test against a REAL Postgres database (not mocked) proving the
 * satellite-existence pending-stage query actually firm-scopes correctly.
 *
 * Requires a running Postgres reachable at TEST_DATABASE_URL (defaults to a
 * local throwaway db) with prisma/erp.prisma pushed. Skipped automatically if
 * the connection fails, so `bun test` doesn't break in environments without
 * a database — CI should set TEST_DATABASE_URL and NOT skip.
 */
import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { PrismaClient } from "../../generated/erp-client/index.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import {
  purchaseIndentPendingByStage,
  purchaseIndentStageTrace,
} from "../../src/repos/purchase.repo.js";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  `postgresql://${process.env.USER}@localhost:5432/chatbot_erp_test2?schema=public`;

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

describe("purchaseIndentPendingByStage — real DB, firm scoping", () => {
  test("a Purab-scoped caller sees RI-001 as past hod_approval, and the count excludes Pmmpl's RI-002", async () => {
    if (!dbAvailable) {
      console.warn("SKIPPED: no test database reachable at", TEST_DB_URL);
      return;
    }

    const stages = await purchaseIndentPendingByStage(prisma, ["Purab"], "test-hash");
    const hodStage = stages.find((s) => s.stageKey === "hod_approval");
    const threePartyStage = stages.find((s) => s.stageKey === "three_party");

    // RI-001 (Purab) already has hodApproval — so it's NOT pending at hod_approval,
    // but it also has no threeParty row yet, so it SHOULD be pending at three_party
    // (its previous stage, hodApproval, is complete).
    expect(hodStage?.pendingCount).toBe(0);
    expect(threePartyStage?.pendingCount).toBe(1);
  });

  test("a Pmmpl-scoped caller sees RI-002 pending at hod_approval, and firm scoping excludes Purab's RI-001", async () => {
    if (!dbAvailable) return;

    const stages = await purchaseIndentPendingByStage(prisma, ["Pmmpl"], "test-hash");
    const hodStage = stages.find((s) => s.stageKey === "hod_approval");
    expect(hodStage?.pendingCount).toBe(1); // only RI-002
  });

  test("a caller with NO firm access sees zero pending everywhere — never a default-to-all leak", async () => {
    if (!dbAvailable) return;

    const stages = await purchaseIndentPendingByStage(prisma, [], "test-hash");
    for (const s of stages) {
      expect(s.pendingCount).toBe(0);
    }
  });

  test("a caller scoped to BOTH firms sees the union", async () => {
    if (!dbAvailable) return;

    const stages = await purchaseIndentPendingByStage(prisma, ["Purab", "Pmmpl"], "test-hash");
    const hodStage = stages.find((s) => s.stageKey === "hod_approval");
    expect(hodStage?.pendingCount).toBe(1); // only RI-002 (RI-001 already passed hod)
  });
});

describe("purchaseIndentStageTrace — real DB", () => {
  test("RI-001 shows hod_approval completed with a real timestamp, three_party pending", async () => {
    if (!dbAvailable) return;

    const steps = await purchaseIndentStageTrace(prisma, 1);
    const hod = steps.find((s) => s.stageKey === "hod_approval");
    const threeParty = steps.find((s) => s.stageKey === "three_party");

    expect(hod?.completed).toBe(true);
    expect(hod?.completedAt).not.toBeNull();
    expect(threeParty?.completed).toBe(false);
    expect(threeParty?.completedAt).toBeNull();
  });

  test("RI-002 shows every stage pending — nothing completed yet", async () => {
    if (!dbAvailable) return;

    const steps = await purchaseIndentStageTrace(prisma, 2);
    expect(steps.every((s) => !s.completed)).toBe(true);
  });

  test("a nonexistent indent id returns an empty trace, not an error", async () => {
    if (!dbAvailable) return;

    const steps = await purchaseIndentStageTrace(prisma, 999999);
    expect(steps).toEqual([]);
  });
});
