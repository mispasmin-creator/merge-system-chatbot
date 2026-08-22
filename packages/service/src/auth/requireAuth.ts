/**
 * Hono middleware: verify Bearer JWT → check Denylist → load login row →
 * resolveScope(). Attaches `{ login, scope }` to the request context. Every
 * chat/tool route requires this; nothing downstream re-derives scope from
 * anything other than what this middleware puts on the context.
 *
 * Denylist is the ONLY revocation mechanism this service has, because `login`
 * has no `is_active` column and tokens live 30 days with a payload of `{ id }`
 * only (see CLAUDE.md risk #7 and prisma/chat.prisma's Denylist model).
 */
import type { Context, Next } from "hono";
import type { PrismaClient as ErpClient } from "../../generated/erp-client/index.js";
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";
import type Redis from "ioredis";
import { verifyJwt, TokenVerificationError } from "./verifyJwt.js";
import { loadLogin, LoginNotFoundError } from "./loadLogin.js";
import { resolveScope, type Scope } from "../scope/resolveScope.js";
import type { AliasSource } from "../scope/firmAliases.js";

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
    if (!header?.startsWith("Bearer ")) {
      return c.json({ error: "Not authorized, no token provided" }, 401);
    }
    const token = header.slice("Bearer ".length);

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
