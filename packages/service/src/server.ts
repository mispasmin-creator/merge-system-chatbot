import { loadEnv, redactedSummary } from "./env.js";
import { getErpClient, disconnectErpClient } from "./db/erp.client.js";
import { getChatClient, disconnectChatClient } from "./db/chat.client.js";
import { getRedis, disconnectRedis } from "./db/redis.js";
import { buildApp, runBootSelfTests } from "./app.js";

const env = loadEnv();
console.log("Booting chatbot service with config:", redactedSummary(env));

const erp = getErpClient(env.ERP_DATABASE_URL_RO);
const chat = getChatClient(env.CHAT_DATABASE_URL);
const redis = getRedis(env.REDIS_URL);

await runBootSelfTests({ env, erp, chat, redis });
console.log("Boot self-tests passed (read-only role verified).");

const app = buildApp({ env, erp, chat, redis });

const server = Bun.serve({
  port: env.PORT,
  // Bun closes a connection after 10 quiet seconds by default, which is shorter than the 15 s
  // heartbeat and would cut off answers that take a while to start.
  idleTimeout: 60,
  fetch: app.fetch,
});

console.log(`chatbot service listening on :${server.port}`);

async function shutdown() {
  console.log("Shutting down...");
  server.stop();
  await Promise.all([disconnectErpClient(), disconnectChatClient(), disconnectRedis()]);
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
