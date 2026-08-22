/**
 * Thin OpenAI client wrapper: retries on transient errors, honors
 * AbortController (needed for SSE client-disconnect handling — see
 * chat/sse.ts — and for the per-request wall-clock cap in agentLoop.ts).
 */
import OpenAI from "openai";

let client: OpenAI | null = null;

export function getOpenAiClient(apiKey: string): OpenAI {
  if (client) return client;
  client = new OpenAI({ apiKey, maxRetries: 2 });
  return client;
}

export const SYSTEM_PROMPT_PATH = new URL("./prompts/system.md", import.meta.url);

let cachedSystemPrompt: string | null = null;
export async function loadSystemPrompt(): Promise<string> {
  if (cachedSystemPrompt) return cachedSystemPrompt;
  cachedSystemPrompt = await Bun.file(SYSTEM_PROMPT_PATH).text();
  return cachedSystemPrompt;
}
