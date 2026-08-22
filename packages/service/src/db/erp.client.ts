/**
 * The ERP Prisma client — READ ONLY, both by Postgres grant (chatbot_ro, see
 * sql/01-chatbot-ro-role.sql) and by convention (only repos/** and jobs/** may
 * import this module; see the layering rule in CLAUDE.md).
 *
 * Uses @prisma/adapter-pg (a driver adapter over `pg`) rather than Prisma's
 * default Rust query engine binary, per CLAUDE.md's "Runtime & tooling (Bun)"
 * section — this is the one runtime risk flagged for a Phase 0 spike. If this
 * client fails to boot cleanly under Bun, the documented fallback is Kysely +
 * kysely-codegen (relation-path scoping becomes hand-written joins instead of
 * Prisma's nested `where`, at the cost of more review surface).
 */
import { PrismaClient } from "../../generated/erp-client/index.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

let client: PrismaClient | null = null;
let pool: Pool | null = null;

export function getErpClient(databaseUrl: string): PrismaClient {
  if (client) return client;
  pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  client = new PrismaClient({ adapter });
  return client;
}

export async function disconnectErpClient(): Promise<void> {
  await client?.$disconnect();
  await pool?.end();
  client = null;
  pool = null;
}

/**
 * Boot self-test (b) from CLAUDE.md §10: asserts the RO role really is read-only
 * by attempting a write and requiring it to fail. Run once at startup, before
 * /readyz reports healthy.
 */
export async function assertReadOnlyRole(prisma: PrismaClient): Promise<void> {
  try {
    await prisma.$executeRawUnsafe("CREATE TEMP TABLE _chatbot_ro_selftest (x int)");
    // If this succeeds, the role is NOT read-only enough — fail loudly rather than proceed.
    await prisma.$executeRawUnsafe("DROP TABLE _chatbot_ro_selftest");
    throw new Error(
      "SECURITY: chatbot_ro role was able to CREATE TEMP TABLE. " +
        "Re-check sql/01-chatbot-ro-role.sql was applied — default_transaction_read_only must be 'on'."
    );
  } catch (err) {
    // A permission-denied error here is SUCCESS for this self-test.
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("SECURITY:")) throw err;
    if (!/read-only|permission denied|cannot execute/i.test(message)) {
      throw new Error(`Unexpected error during read-only self-test (not a clear permission denial): ${message}`);
    }
    // else: expected failure, role is correctly read-only.
  }
}
