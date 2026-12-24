import { describe, test, expect } from "bun:test";
import jwt from "jsonwebtoken";
import "../../src/tools/impl/index.js";
import { buildApp } from "../../src/app.js";
import { executeTool, type ToolContext } from "../../src/tools/execute.js";
import { buildToolset } from "../../src/tools/buildToolset.js";
import { resolveScope, type Scope } from "../../src/scope/resolveScope.js";

const JWT_SECRET_BACKEND = "test-jwt-secret-for-reports";

interface StoredArtifact {
  id: string;
  loginId: number;
  conversationId: string | null;
  archetype: string;
  title: string;
  filename: string;
  format: string;
  mimeType: string;
  rowCount: number;
  firmScopeJson: string | null;
  specJson: string | null;
  resultSetRefId: string | null;
  payload: Buffer;
  createdAt: Date;
  expiresAt: Date;
  downloadLog: string | null;
}

interface StoredResultSet {
  id: string;
  conversationId: string;
  loginId: number;
  toolName: string;
  rowsJson: string;
  firmScopeJson: string;
  createdAt: Date;
  expiresAt: Date;
}

function createFakeChatDb() {
  let seq = 1;
  const artifacts = new Map<string, StoredArtifact>();
  const resultSets = new Map<string, StoredResultSet>();

  const chat = {
    denylist: {
      findUnique: async () => null,
    },
    firmAlias: {
      findMany: async () => [],
    },
    reportArtifact: {
      create: async ({ data }: { data: Omit<StoredArtifact, "id" | "createdAt" | "downloadLog"> }) => {
        const id = `rep_test_${seq++}`;
        const row: StoredArtifact = {
          id,
          createdAt: new Date(),
          downloadLog: null,
          ...data,
        };
        artifacts.set(id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        return artifacts.get(where.id) ?? null;
      },
      findMany: async ({
        where,
        take,
      }: {
        where: { conversationId?: string; loginId?: number; id?: string; expiresAt?: { gt?: Date } };
        take?: number;
      }) => {
        const all = [...artifacts.values()]
          .filter((a) => {
            if (where.id && a.id !== where.id) return false;
            if (where.conversationId && a.conversationId !== where.conversationId) return false;
            if (where.loginId !== undefined && a.loginId !== where.loginId) return false;
            if (where.expiresAt?.gt && a.expiresAt <= where.expiresAt.gt) return false;
            return true;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return take ? all.slice(0, take) : all;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<StoredArtifact> }) => {
        const row = artifacts.get(where.id);
        if (!row) throw new Error("Not found");
        Object.assign(row, data);
        return row;
      },
    },
    conversationResultSet: {
      create: async ({ data }: { data: Omit<StoredResultSet, "id" | "createdAt"> }) => {
        const id = `crs_test_${seq++}`;
        const row: StoredResultSet = { id, createdAt: new Date(), ...data };
        resultSets.set(id, row);
        return row;
      },
      findFirst: async ({
        where,
      }: {
        where: { id?: string; conversationId?: string; loginId?: number; expiresAt?: { gt?: Date } };
      }) => {
        return (
          [...resultSets.values()].find((r) => {
            if (where.id && r.id !== where.id) return false;
            if (where.conversationId && r.conversationId !== where.conversationId) return false;
            if (where.loginId !== undefined && r.loginId !== where.loginId) return false;
            if (where.expiresAt?.gt && r.expiresAt <= where.expiresAt.gt) return false;
            return true;
          }) ?? null
        );
      },
    },
    _artifacts: artifacts,
  };

  return chat;
}

const LOGIN_ROWS: Record<number, { id: number; username: string; role: string; page_access: string | null; firm_name: string; name: string | null }> = {
  1: { id: 1, username: "purab_user", role: "user", page_access: "all", firm_name: "Purab", name: "Purab User" },
  2: { id: 2, username: "rkl_user", role: "user", page_access: "all", firm_name: "Rkl", name: "Rkl User" },
};

function createFakeErpDb() {
  return {
    login: {
      findUnique: async ({ where }: { where: { id: number } }) => LOGIN_ROWS[where.id] ?? null,
    },
  };
}

function makeTestApp(chat: ReturnType<typeof createFakeChatDb>) {
  const erp = createFakeErpDb();
  return buildApp({
    env: {
      PORT: 5100,
      NODE_ENV: "test",
      LOG_LEVEL: "fatal",
      ERP_DATABASE_URL_RO: "postgresql://unused",
      CHAT_DATABASE_URL: "postgresql://unused",
      REDIS_URL: "redis://localhost:6379",
      JWT_SECRET_BACKEND,
      OPENAI_API_KEY: "unused",
      OPENAI_MODEL: "gpt-4.1",
      OPENAI_MODEL_CLASSIFIER: "gpt-4.1-mini",
      API_URL_BACKEND: "http://localhost:5000/api",
      FRONTEND_BASE_URL: "http://localhost:3000",
      CORS_ORIGINS: ["http://localhost:3000"],
      SEARCH_PROVIDER: "none",
      DAILY_TOKEN_BUDGET_PER_USER: 600_000,
      MAX_TOOL_ROUNDS: 8,
      REQUEST_TIMEOUT_MS: 25_000,
    },
    erp: erp as never,
    chat: chat as never,
    redis: null,
  });
}

const SAMPLE_PURCHASE_ROWS = {
  items: [
    {
      vendorName: "Bihar Refractories",
      orderDate: "2026-11-03T00:00:00Z",
      purchaseDate: "2026-11-08T00:00:00Z",
      qty: 150,
      uom: "MT",
      amount: 320000,
    },
    {
      vendorName: "Kalinga Minerals",
      orderDate: "2026-11-11T00:00:00Z",
      purchaseDate: "2026-11-16T00:00:00Z",
      qty: 80,
      uom: "MT",
      amount: 140000,
    },
  ],
  rowCount: 2,
  truncated: false,
};

const REPORT_ARGS_BASE = {
  title: "Top Purchases — November 2026",
  subtitle: "Vendor breakdown",
  resultSetId: "rs_1",
  columns: [
    { key: "vendorName", header: "Vendor Name", format: "text", align: "left", width: 35, unitKey: null },
    { key: "orderDate", header: "Order Date", format: "date", align: "center", width: 20, unitKey: null },
    { key: "purchaseDate", header: "Purchase Date", format: "date", align: "center", width: 20, unitKey: null },
    { key: "qty", header: "Units Purchased", format: "qty", align: "right", width: 25, unitKey: "uom" },
  ],
  highlight: null,
  totals: [{ col: "qty", agg: "sum" }],
  notes: null,
};

function scopeFor(loginId: number): Scope {
  return resolveScope(LOGIN_ROWS[loginId]!);
}

function makeToolCtx(scope: Scope, chat: ReturnType<typeof createFakeChatDb>, conversationId = "conv_1"): ToolContext {
  const resultSets = new Map<string, unknown>();
  resultSets.set("rs_1", SAMPLE_PURCHASE_ROWS);
  return {
    scope,
    erp: createFakeErpDb() as never,
    chat: chat as never,
    redis: null,
    erpApiConfig: { baseUrl: "http://localhost:5000/api" },
    resultSets,
    resultSetSources: new Map([["rs_1", "list_entities"]]),
    conversationId,
    generatedArtifacts: [],
    requestId: "req-test-reports",
  };
}

describe("dynamic PDF & Excel report generation + secure download routes", () => {
  test("generates Excel via generate_excel_report and serves valid XLSX over authenticated GET /v1/reports/:id/excel", async () => {
    const chat = createFakeChatDb();
    const app = makeTestApp(chat);
    const purab = scopeFor(1);
    const { allowedNames } = buildToolset(purab);
    const ctx = makeToolCtx(purab, chat);

    const res = await executeTool("generate_excel_report", REPORT_ARGS_BASE, ctx, allowedNames);
    expect(res.ok).toBe(true);
    const data = res.data as { artifacts: Array<{ artifactId: string; downloadUrl: string; format: string; filename: string }> };
    expect(data.artifacts).toHaveLength(1);
    expect(data.artifacts[0]!.format).toBe("xlsx");
    expect(data.artifacts[0]!.filename).toBe("top-purchases-november-2026.xlsx");
    expect(data.artifacts[0]!.downloadUrl).toBe(`/v1/reports/${data.artifacts[0]!.artifactId}/excel`);
    expect(ctx.generatedArtifacts).toHaveLength(1);

    const token = jwt.sign({ id: 1 }, JWT_SECRET_BACKEND, { expiresIn: "1h" });
    const httpRes = await app.request(data.artifacts[0]!.downloadUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(httpRes.status).toBe(200);
    expect(httpRes.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect(httpRes.headers.get("Content-Disposition")).toBe(
      'attachment; filename="top-purchases-november-2026.xlsx"'
    );

    const buf = Buffer.from(await httpRes.arrayBuffer());
    expect(buf.subarray(0, 2).toString("latin1")).toBe("PK");
    expect(buf.includes("xl/worksheets/sheet1.xml")).toBe(true);
    expect(buf.length).toBeGreaterThan(2000);
  });

  test("generates both PDF and Excel from the same dataset with format='both' and serves inline PDF", async () => {
    const chat = createFakeChatDb();
    const app = makeTestApp(chat);
    const purab = scopeFor(1);
    const { allowedNames } = buildToolset(purab);
    const ctx = makeToolCtx(purab, chat);

    const res = await executeTool(
      "generate_report",
      { ...REPORT_ARGS_BASE, format: "both" },
      ctx,
      allowedNames
    );
    expect(res.ok).toBe(true);
    const data = res.data as { artifacts: Array<{ artifactId: string; downloadUrl: string; format: string }> };
    expect(data.artifacts).toHaveLength(2);
    const pdfArt = data.artifacts.find((a) => a.format === "pdf")!;
    const xlsxArt = data.artifacts.find((a) => a.format === "xlsx")!;
    expect(pdfArt.downloadUrl).toBe(`/v1/reports/${pdfArt.artifactId}/pdf`);
    expect(xlsxArt.downloadUrl).toBe(`/v1/reports/${xlsxArt.artifactId}/excel`);

    const token = jwt.sign({ id: 1 }, JWT_SECRET_BACKEND, { expiresIn: "1h" });
    const pdfRes = await app.request(pdfArt.downloadUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Content-Disposition")).toContain("inline; filename=");
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  test("supports follow-up 'Where is my PDF?' and re-exporting the same dataset in Excel", async () => {
    const chat = createFakeChatDb();
    const purab = scopeFor(1);
    const { allowedNames } = buildToolset(purab);

    // Turn 1: user generates a PDF report
    const ctxTurn1 = makeToolCtx(purab, chat, "conv_followup");
    const genRes = await executeTool("generate_pdf_report", REPORT_ARGS_BASE, ctxTurn1, allowedNames);
    expect(genRes.ok).toBe(true);
    const pdfId = (genRes.data as { artifactId: string }).artifactId;

    // Turn 2: "Where is my PDF?" (fresh empty resultSets map for new turn)
    const ctxTurn2: ToolContext = {
      ...makeToolCtx(purab, chat, "conv_followup"),
      resultSets: new Map(),
    };
    const lookupRes = await executeTool(
      "get_conversation_reports",
      { format: "pdf", exportAs: null, artifactId: null },
      ctxTurn2,
      allowedNames
    );
    expect(lookupRes.ok).toBe(true);
    const found = (lookupRes.data as { artifacts: Array<{ artifactId: string; downloadUrl: string }> }).artifacts;
    expect(found).toHaveLength(1);
    expect(found[0]!.artifactId).toBe(pdfId);
    expect(ctxTurn2.generatedArtifacts).toHaveLength(1);

    // Turn 3: "Now give me the same report in Excel"
    const ctxTurn3: ToolContext = {
      ...makeToolCtx(purab, chat, "conv_followup"),
      resultSets: new Map(),
    };
    const reexportRes = await executeTool(
      "get_conversation_reports",
      { format: "any", exportAs: "xlsx", artifactId: null },
      ctxTurn3,
      allowedNames
    );
    expect(reexportRes.ok).toBe(true);
    const reexported = (reexportRes.data as { artifacts: Array<{ format: string; rowCount: number }> }).artifacts;
    expect(reexported).toHaveLength(1);
    expect(reexported[0]!.format).toBe("xlsx");
    expect(reexported[0]!.rowCount).toBe(2);
  });

  test("enforces auth, ownership, firm scope, format check, ID validation, and expiration on download", async () => {
    const chat = createFakeChatDb();
    const app = makeTestApp(chat);
    const purab = scopeFor(1);
    const { allowedNames } = buildToolset(purab);
    const ctx = makeToolCtx(purab, chat);

    const res = await executeTool("generate_pdf_report", REPORT_ARGS_BASE, ctx, allowedNames);
    const pdfId = (res.data as { artifactId: string }).artifactId;

    // 1. Unauthenticated -> 401
    const unauth = await app.request(`/v1/reports/${pdfId}/pdf`);
    expect(unauth.status).toBe(401);

    // 2. Different user (loginId 2 / Rkl) -> 404 (no existence leak)
    const tokenUser2 = jwt.sign({ id: 2 }, JWT_SECRET_BACKEND, { expiresIn: "1h" });
    const otherUser = await app.request(`/v1/reports/${pdfId}/pdf`, {
      headers: { Authorization: `Bearer ${tokenUser2}` },
    });
    expect(otherUser.status).toBe(404);

    // 3. Wrong format route for a PDF -> 404
    const tokenUser1 = jwt.sign({ id: 1 }, JWT_SECRET_BACKEND, { expiresIn: "1h" });
    const wrongFormat = await app.request(`/v1/reports/${pdfId}/excel`, {
      headers: { Authorization: `Bearer ${tokenUser1}` },
    });
    expect(wrongFormat.status).toBe(404);

    // 4. Malformed ID -> 400
    const badId = await app.request(`/v1/reports/bad!id/pdf`, {
      headers: { Authorization: `Bearer ${tokenUser1}` },
    });
    expect(badId.status).toBe(400);

    // 5. Firm scope downgraded (artifact claims firm "Rkl", user only has "Purab") -> 403
    chat._artifacts.get(pdfId)!.firmScopeJson = JSON.stringify(["Rkl"]);
    const downgraded = await app.request(`/v1/reports/${pdfId}/pdf`, {
      headers: { Authorization: `Bearer ${tokenUser1}` },
    });
    expect(downgraded.status).toBe(403);

    // 6. Expired report -> 410
    chat._artifacts.get(pdfId)!.firmScopeJson = JSON.stringify(["Purab"]);
    chat._artifacts.get(pdfId)!.expiresAt = new Date(Date.now() - 1000);
    const expired = await app.request(`/v1/reports/${pdfId}/pdf`, {
      headers: { Authorization: `Bearer ${tokenUser1}` },
    });
    expect(expired.status).toBe(410);
  });

  test("empty ERP dataset returns clear error without storing a broken file", async () => {
    const chat = createFakeChatDb();
    const purab = scopeFor(1);
    const { allowedNames } = buildToolset(purab);
    const ctx = makeToolCtx(purab, chat);
    ctx.resultSets.set("rs_1", { items: [], rowCount: 0, truncated: false });

    const res = await executeTool("generate_excel_report", REPORT_ARGS_BASE, ctx, allowedNames);
    expect(res.ok).toBe(true);
    expect((res.data as { error?: string }).error).toMatch(/No matching records/i);
    expect(ctx.generatedArtifacts).toHaveLength(0);
    expect(chat._artifacts.size).toBe(0);
  });
});
