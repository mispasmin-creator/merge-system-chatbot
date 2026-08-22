/**
 * Single ioredis client, shared across scope cache, tool-result cache, rate
 * limits, token budget ledger, SSE abort pub/sub, and the glossary cache.
 * See CLAUDE.md's "Redis usage" table for the full key/TTL map.
 */
import Redis from "ioredis";

let client: Redis | null = null;

export function getRedis(url: string): Redis {
  if (client) return client;
  client = new Redis(url, {
    maxRetriesPerRequest: 3,
    lazyConnect: false,
  });
  return client;
}

export async function disconnectRedis(): Promise<void> {
  await client?.quit();
  client = null;
}
