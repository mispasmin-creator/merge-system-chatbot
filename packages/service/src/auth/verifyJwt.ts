/**
 * Verifies a JWT minted by master-system-backend's login flow
 * (src/controllers/userController.js: `jwt.sign({ id }, JWT_SECRET, { expiresIn: '30d' })`).
 *
 * The payload is `{ id }` ONLY — no role, no firm, no page_access. This service
 * never trusts anything beyond the numeric id; every other fact about the caller
 * comes from a fresh read of the `login` table (see auth/loadLogin.ts).
 *
 * This service NEVER mints end-user tokens itself — it only verifies tokens the
 * backend already issued. The one exception is ERP_SERVICE_TOKEN, a separate,
 * long-lived credential for a dedicated service login row (see erpApi/client.ts),
 * which is configured via env, not minted here.
 */
import jwt from "jsonwebtoken";

export interface DecodedToken {
  id: number;
  iat: number;
  exp: number;
}

export class TokenVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenVerificationError";
  }
}

export function verifyJwt(token: string, secret: string): DecodedToken {
  try {
    const decoded = jwt.verify(token, secret) as unknown;
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof (decoded as Record<string, unknown>).id !== "number"
    ) {
      throw new TokenVerificationError("Token payload does not contain a numeric id.");
    }
    return decoded as DecodedToken;
  } catch (err) {
    if (err instanceof TokenVerificationError) throw err;
    throw new TokenVerificationError(
      `JWT verification failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/** Mints a throwaway token for the boot self-test that proves JWT_SECRET matches the backend. */
export function mintThrowawayTokenForSelfTest(secret: string): string {
  return jwt.sign({ id: -1 }, secret, { expiresIn: "10s" });
}
