/**
 * LLM client factory. Supports two providers behind one OpenAI-shaped interface:
 *   - "openai"    → the official OpenAI SDK
 *   - "anthropic" → Claude, via the adapter in ./anthropic.ts
 * Both retry on transient errors and honor AbortController (needed for SSE
 * client-disconnect handling — see chat/sse.ts — and for the per-request
 * wall-clock cap in agentLoop.ts).
 *
 * Provider choice: LLM_PROVIDER if set, otherwise OpenAI when OPENAI_API_KEY is
 * present, otherwise Claude when ANTHROPIC_API_KEY is present.
 */
import OpenAI from "openai";
import { createAnthropicClient } from "./anthropic.js";

export type LlmProvider = "openai" | "anthropic";

export const DEFAULT_MODELS = {
  openai: { model: "gpt-4.1", classifier: "gpt-4.1-mini" },
  anthropic: { model: "claude-sonnet-5-5", classifier: "claude-haiku-5-5" },
} as const;

export interface LlmEnv {
  LLM_PROVIDER?: LlmProvider;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_MODEL_CLASSIFIER?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  ANTHROPIC_MODEL_CLASSIFIER?: string;
}

export interface LlmConfig {
  provider: LlmProvider;
  apiKey: string;
  model: string;
  classifierModel: string;
}

/** Resolves which provider/key/models to use from the validated env. */
export function resolveLlmConfig(env: LlmEnv): LlmConfig {
  const provider: LlmProvider = env.LLM_PROVIDER ?? (env.OPENAI_API_KEY ? "openai" : "anthropic");
  if (provider === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) throw new Error("LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set");
    return {
      provider,
      apiKey: env.ANTHROPIC_API_KEY,
      model: env.ANTHROPIC_MODEL || DEFAULT_MODELS.anthropic.model,
      classifierModel: env.ANTHROPIC_MODEL_CLASSIFIER || DEFAULT_MODELS.anthropic.classifier,
    };
  }
  if (!env.OPENAI_API_KEY) throw new Error("LLM_PROVIDER=openai but OPENAI_API_KEY is not set");
  return {
    provider,
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL || DEFAULT_MODELS.openai.model,
    classifierModel: env.OPENAI_MODEL_CLASSIFIER || DEFAULT_MODELS.openai.classifier,
  };
}

let client: OpenAI | null = null;
let clientFor = "";

/** OpenAI-shaped client for the configured provider (Claude is adapted to the same shape). */
export function getLlmClient(cfg: Pick<LlmConfig, "provider" | "apiKey">): OpenAI {
  // Rebuilt when the key changes: a super admin can replace it while the service runs.
  const wanted = `${cfg.provider}:${cfg.apiKey}`;
  if (client && clientFor === wanted) return client;
  clientFor = wanted;
  client =
    cfg.provider === "anthropic"
      ? (createAnthropicClient(cfg.apiKey) as unknown as OpenAI)
      : new OpenAI({ apiKey: cfg.apiKey, maxRetries: 2 });
  return client;
}

/** Back-compat: direct OpenAI client by key. */
export function getOpenAiClient(apiKey: string): OpenAI {
  return getLlmClient({ provider: "openai", apiKey });
}

export const SYSTEM_PROMPT_PATH = new URL("./prompts/system.md", import.meta.url);

let cachedSystemPrompt: string | null = null;
export async function loadSystemPrompt(): Promise<string> {
  if (cachedSystemPrompt) return cachedSystemPrompt;
  cachedSystemPrompt = await Bun.file(SYSTEM_PROMPT_PATH).text();
  return cachedSystemPrompt;
}
