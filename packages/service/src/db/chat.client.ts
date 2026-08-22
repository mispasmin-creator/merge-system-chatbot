/**
 * The chat/audit Prisma client — read-write, but against a SEPARATE database
 * (see sql/02-chatbot-db.sql) with the chatbot_rw role, which has zero grants
 * on the ERP database. This is the write path for Invariant #1: mutation of
 * ERP data is impossible, but chat data (conversations, audit, glossary,
 * usage, artifacts) is owned and mutable here.
 */
import { PrismaClient } from "../../generated/chat-client/index.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

let client: PrismaClient | null = null;
let pool: Pool | null = null;

export function getChatClient(databaseUrl: string): PrismaClient {
  if (client) return client;
  pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  client = new PrismaClient({ adapter });
  return client;
}

export async function disconnectChatClient(): Promise<void> {
  await client?.$disconnect();
  await pool?.end();
  client = null;
  pool = null;
}
