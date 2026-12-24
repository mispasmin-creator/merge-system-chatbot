/**
 * How a signed-in ERP user reaches this service: the ERP frontend proxies /api/chatbot/* here and
 * the browser attaches the HttpOnly access_token cookie. Checks what is accepted and refused.
 */
import { describe, test, expect } from "bun:test";
import jwt from "jsonwebtoken";
import { buildApp } from "../../src/app.js";

const JWT_SECRET_BACKEND = "test-jwt-secret-for-cookies";
const LOGINS: Record<number, object> = {
  1: { id: 1, username: "u1", role: "user", page_access: '{"Indent":{"firms":["all"]}}', firm_name: "Purab", name: null, isActive: true },
  2: { id: 2, username: "u2", role: "super_admin", page_access: "all", firm_name: "all", name: null, isActive: false },
};

const app = buildApp({
  env: { JWT_SECRET_BACKEND, CORS_ORIGINS: ["http://localhost:3000"] } as never,
  erp: { login: { findUnique: async ({ where }: { where: { id: number } }) => LOGINS[where.id] ?? null } } as never,
  chat: { denylist: { findUnique: async () => null }, firmAlias: { findMany: async () => [] } } as never,
  redis: null,
});

const token = (id: number, type?: string) => jwt.sign(type ? { id, type } : { id }, JWT_SECRET_BACKEND, { expiresIn: "15m" });
const scope = (headers: Record<string, string>) => app.request("/v1/me/scope", { headers });

describe("cookie sign-in through the ERP proxy", () => {
  test("the ERP's access cookie works with the chat header", async () => {
    const res = await scope({ Cookie: `refresh_token=x; access_token=${token(1, "access")}`, "X-Passary-Chat": "1" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { firms: string[] }).firms).toEqual(["Purab"]);
  });

  test("a cookie without the chat header is refused (cross-site request protection)", async () => {
    expect((await scope({ Cookie: `access_token=${token(1, "access")}` })).status).toBe(401);
  });

  test("another site's preflight for the chat header is not allowed", async () => {
    const res = await app.request("/v1/chat/stream", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-passary-chat" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("a refresh token is never accepted, by cookie or header", async () => {
    const t = token(1, "refresh");
    expect((await scope({ Cookie: `access_token=${t}`, "X-Passary-Chat": "1" })).status).toBe(401);
    expect((await scope({ Authorization: `Bearer ${t}` })).status).toBe(401);
  });

  test("a deactivated login is refused even with a valid token", async () => {
    expect((await scope({ Authorization: `Bearer ${token(2, "access")}` })).status).toBe(401);
  });

  test("a Bearer token still works for scripts and evals", async () => {
    expect((await scope({ Authorization: `Bearer ${token(1)}` })).status).toBe(200);
  });
});
