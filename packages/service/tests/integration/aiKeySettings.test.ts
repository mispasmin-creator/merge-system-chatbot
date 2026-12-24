/** The AI key a super admin saves in the ERP: who may manage it, how it is stored, and when it is used. */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import jwt from "jsonwebtoken";
import { buildApp } from "../../src/app.js";
import { createAiKeySettings, decryptSetting, encryptSetting, isKeyProblem } from "../../src/llm/aiKeySettings.js";

const JWT_SECRET_BACKEND = "test-jwt-secret-for-ai-key";
const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ";
const login = (id: number, role: string) => ({ id, username: `u${id}`, role, page_access: "all", firm_name: "all", name: null, isActive: true });
const LOGINS: Record<number, ReturnType<typeof login>> = { 1: login(1, "super_admin"), 2: login(2, "admin"), 3: login(3, "user") };

function setup(env: object = {}) {
  const rows = new Map<string, { key: string; value: string; updatedAt: Date }>();
  const audits: { kind: string; detailJson: string }[] = [];
  const chat = {
    denylist: { findUnique: async () => null },
    firmAlias: { findMany: async () => [] },
    auditEvent: { create: async ({ data }: { data: { kind: string; detailJson: string } }) => void audits.push(data) },
    appSetting: {
      findUnique: async ({ where }: { where: { key: string } }) => rows.get(where.key) ?? null,
      upsert: async ({ where, create }: { where: { key: string }; create: { key: string; value: string } }) =>
        void rows.set(where.key, { ...create, updatedAt: new Date() }),
      deleteMany: async ({ where }: { where: { key: string } }) => void rows.delete(where.key),
    },
  } as never;
  const fullEnv = { JWT_SECRET_BACKEND, CORS_ORIGINS: [], DAILY_TOKEN_BUDGET_PER_USER: 1000, ...env } as never;
  const app = buildApp({
    env: fullEnv,
    erp: { login: { findUnique: async ({ where }: { where: { id: number } }) => LOGINS[where.id] ?? null } } as never,
    chat,
    redis: null,
  });
  const call = (id: number, method: string, body?: object, path = "/v1/admin/ai-key") =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${jwt.sign({ id, type: "access" }, JWT_SECRET_BACKEND)}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { rows, audits, call, settings: createAiKeySettings({ env: fullEnv, chat }) };
}

const realFetch = globalThis.fetch;
let providerStatus = 200;
let providerCalls = 0;
beforeEach(() => {
  providerStatus = 200;
  providerCalls = 0;
  globalThis.fetch = (async () => (providerCalls++, new Response("{}", { status: providerStatus }))) as never;
});
afterEach(() => void (globalThis.fetch = realFetch));

describe("AI key settings", () => {
  test("only the super admin can read, save or remove it", async () => {
    const { call, rows } = setup();
    for (const id of [2, 3]) {
      expect((await call(id, "GET")).status).toBe(403);
      expect((await call(id, "PUT", { provider: "anthropic", apiKey: KEY })).status).toBe(403);
      expect((await call(id, "DELETE")).status).toBe(403);
    }
    expect(rows.size).toBe(0);
    expect(providerCalls).toBe(0);
  });

  test("a saved key is encrypted, never returned, and replaces the .env key at once", async () => {
    const { call, rows, audits, settings } = setup({ OPENAI_API_KEY: "sk-from-env-0000", LLM_PROVIDER: "openai" });
    expect(await settings.config()).toMatchObject({ provider: "openai", apiKey: "sk-from-env-0000" });

    const res = await call(1, "PUT", { provider: "anthropic", apiKey: ` ${KEY}\n` });
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ configured: true, source: "saved", provider: "anthropic", last4: "WXYZ" });
    expect(text + JSON.stringify([...rows.values()]) + JSON.stringify(audits)).not.toContain("abcdefghij");
    expect(audits.map((a) => a.kind)).toEqual(["ai_key_saved"]);
    await settings.status();
    expect(await settings.config()).toMatchObject({ provider: "anthropic", apiKey: KEY });

    expect(await (await call(1, "DELETE")).json()).toMatchObject({ source: "server", provider: "openai" });
  });

  test("a key the provider refuses, or cannot check, is not saved", async () => {
    const { call, rows } = setup();
    for (const [provider, ours] of [[401, 400], [403, 400], [404, 400], [500, 502]] as const) {
      providerStatus = provider;
      expect((await call(1, "PUT", { provider: "anthropic", apiKey: KEY })).status).toBe(ours);
    }
    expect((await call(1, "PUT", { provider: "openai", apiKey: KEY })).status).toBe(400);
    expect((await call(1, "PUT", { provider: "anthropic", apiKey: "short" })).status).toBe(400);
    expect(rows.size).toBe(0);
  });

  test("without any key, users get a clear message instead of an error", async () => {
    const { call } = setup();
    const res = await call(3, "POST", { message: "How many indents are pending?" }, "/v1/chat");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { answer: string }).answer).toContain("Super Admin");
    const stream = await (await call(3, "POST", { message: "Kitne indents pending hain?" }, "/v1/chat/stream")).text();
    expect(stream).toContain("Super Admin");
    expect(stream).toContain("event: done");
  });

  test("encryption needs the right secret and detects changes", () => {
    const stored = encryptSetting("value", JWT_SECRET_BACKEND);
    expect(decryptSetting(stored, JWT_SECRET_BACKEND)).toBe("value");
    expect(decryptSetting(stored, "another-secret")).toBeNull();
    expect(decryptSetting(stored.slice(0, -4) + "AAAA", JWT_SECRET_BACKEND)).toBeNull();
  });

  test("a changed JWT_SECRET_BACKEND asks for the key again", async () => {
    const { rows, settings } = setup();
    rows.set("ai_key", { key: "ai_key", value: encryptSetting("{}", "old-secret"), updatedAt: new Date() });
    expect(await settings.status()).toMatchObject({ configured: false, needsReentry: true });
  });

  test("bad key and no-credit errors are recognised", () => {
    expect(isKeyProblem({ status: 401 })).toBe(true);
    expect(isKeyProblem({ status: 400, message: "Your credit balance is too low" })).toBe(true);
    expect(isKeyProblem({ status: 429, code: "insufficient_quota" })).toBe(true);
    expect(isKeyProblem({ status: 429 })).toBe(false);
    expect(isKeyProblem(new Error("network"))).toBe(false);
  });
});
