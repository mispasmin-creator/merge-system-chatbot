/**
 * Two ways in, checked in this order:
 *   1. `Authorization: Bearer <access token>` (evals, scripts, the widget's test page).
 *   2. The ERP's HttpOnly `access_token` cookie. The ERP frontend proxies /api/chatbot/* to this
 *      service, so the browser sends the cookie by itself and page scripts never see the token.
 *      Cookies are also sent on requests other sites trigger, so this path additionally needs the
 *      X-Passary-Chat header: another site cannot add it without a CORS preflight we refuse.
 *
 * Hono middleware: verify JWT → check Denylist → load login row →
 * resolveScope(). Attaches `{ login, scope }` to the request context. Every
 * chat/tool route requires this; nothing downstream re-derives scope from
 * anything other than what this middleware puts on the context.
 *
 * Access is revoked by deactivating the login in the ERP (loadLogin checks is_active, cached for
 * up to a minute) or, for the chatbot alone, by a Denylist row (prisma/chat.prisma).
 */
import type { Context, Next } from "hono";
import { getCookie } from "hono/cookie";
import type { PrismaClient as ErpClient } from "../../generated/erp-client/index.js";
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";
import type Redis from "ioredis";
import { verifyJwt, TokenVerificationError } from "./verifyJwt.js";
import { loadLogin, LoginNotFoundError } from "./loadLogin.js";
import { resolveScope, type Scope } from "../scope/resolveScope.js";
import type { AliasSource } from "../scope/firmAliases.js";

/** Required on cookie-authenticated requests; see the comment at the top of this file. */
export const CHAT_HEADER = "X-Passary-Chat";

export interface AuthedVariables {
  scope: Scope;
  loginId: number;
}

export interface AuthDeps {
  jwtSecret: string;
  erp: ErpClient;
  chat: ChatClient;
  redis: Redis | null;
  loadApprovedAliases: () => Promise<AliasSource[]>;
}

export function requireAuth(deps: AuthDeps) {
  return async (c: Context<{ Variables: AuthedVariables }>, next: Next) => {
    const header = c.req.header("Authorization");
    let token: string | undefined;
    if (header?.startsWith("Bearer ")) token = header.slice("Bearer ".length);
    else if (c.req.header(CHAT_HEADER)) token = getCookie(c, "access_token");
    if (!token) {
      return c.json({ error: "Not authorized, no token provided" }, 401);
    }

    let decoded;
    try {
      decoded = verifyJwt(token, deps.jwtSecret);
    } catch (err) {
      if (err instanceof TokenVerificationError) {
        return c.json({ error: "Not authorized, invalid or expired token" }, 401);
      }
      throw err;
    }

    const denied = await deps.chat.denylist.findUnique({ where: { loginId: decoded.id } });
    if (denied) {
      return c.json({ error: "Session revoked" }, 401);
    }

    let loginRow;
    try {
      loginRow = await loadLogin(deps.erp, deps.redis, decoded.id);
    } catch (err) {
      if (err instanceof LoginNotFoundError) {
        return c.json({ error: "Not authorized, account not found" }, 401);
      }
      throw err;
    }

    const approvedAliases = await deps.loadApprovedAliases();
    const scope = resolveScope(loginRow, approvedAliases);

    c.set("scope", scope);
    c.set("loginId", scope.loginId);
    await next();
  };
}
