/**
 * Reads the `login` row for a verified token's id. Required because the JWT
 * payload is `{ id }` only (see verifyJwt.ts) — role/page_access/firm_name must
 * come from a fresh DB read every time, never from the token or from a stale
 * cached copy beyond the short TTL below.
 *
 * NOTE: the Login Prisma model has no @map on its fields (see prisma/erp.prisma) —
 * the client property names ARE the column names: id, username, password, role,
 * page_access, firm_name, last_login, name. `password` is fetched here for
 * completeness of the row shape but MUST be select:false'd — see the explicit
 * select below. Never let a password hash reach a tool result.
 */
import type { PrismaClient } from "../../generated/erp-client/index.js";
import type { LoginRow } from "../scope/resolveScope.js";
import type Redis from "ioredis";

export class LoginNotFoundError extends Error {
  constructor(id: number) {
    super(`No active login row found for id ${id}. Treated as revoked (see Denylist in CLAUDE.md §9).`);
    this.name = "LoginNotFoundError";
  }
}

const CACHE_TTL_SECONDS = 60; // matches scope cache TTL in CLAUDE.md — permission changes must take effect fast

export async function loadLogin(
  prisma: PrismaClient,
  redis: Redis | null,
  id: number
): Promise<LoginRow> {
  const cacheKey = `login:${id}`;
  if (redis) {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as LoginRow;
  }

  const row = await prisma.login.findUnique({
    where: { id },
    select: {
      id: true,
      username: true,
      role: true,
      page_access: true,
      firm_name: true,
      name: true,
      isActive: true,
      // password intentionally NOT selected — this service never needs it and
      // must never let it flow into a tool result or an audit log.
    },
  });

  // Deactivated accounts lose access here too, as in the backend's `protect` middleware.
  if (!row || row.isActive === false) throw new LoginNotFoundError(id);

  const result: LoginRow = {
    id: row.id,
    username: row.username,
    role: row.role,
    page_access: row.page_access,
    firm_name: row.firm_name,
    name: row.name,
  };

  if (redis) {
    await redis.set(cacheKey, JSON.stringify(result), "EX", CACHE_TTL_SECONDS);
  }

  return result;
}

/** Called by an admin action or the Denylist table check — invalidates the cache immediately. */
export async function invalidateLoginCache(redis: Redis, id: number): Promise<void> {
  await redis.del(`login:${id}`);
}
