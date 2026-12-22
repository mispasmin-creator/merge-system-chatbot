/**
 * Zod-validated config, fail-fast at boot. Never logs a secret value — only
 * names + set/unset. See CLAUDE.md §10 for the full variable table and the
 * two boot self-tests (JWT round-trip, RO-role write-rejection) implemented
 * in server.ts, which run AFTER this module validates presence/shape.
 */
import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5100),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  ERP_DATABASE_URL_RO: z.string().trim().min(1, "ERP_DATABASE_URL_RO is required — the chatbot_ro role's connection string"),
  CHAT_DATABASE_URL: z.string().trim().min(1, "CHAT_DATABASE_URL is required — must be a SEPARATE database from the ERP one"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),

  JWT_SECRET: z.string().trim().min(1, "JWT_SECRET must match master-system-backend's byte-for-byte"),

  // LLM: set the key for the provider you use (OpenAI and/or Claude). LLM_PROVIDER picks one
  // explicitly; if unset, OpenAI is used when OPENAI_API_KEY is set, otherwise Claude.
  LLM_PROVIDER: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["openai", "anthropic"]).optional()),
  OPENAI_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).optional()),
  OPENAI_MODEL: z.string().default("gpt-4.1"),
  OPENAI_MODEL_CLASSIFIER: z.string().default("gpt-4.1-mini"),
  ANTHROPIC_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).optional()),
  // Defaults (claude-sonnet-5-5 / claude-haiku-5-5) are applied in llm/openai.ts when unset.
  ANTHROPIC_MODEL: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
  ANTHROPIC_MODEL_CLASSIFIER: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),

  ERP_API_BASE_URL: z.string().url(),
  // Optional: only inventory answers need it. Empty/unset => inventory_stock reports "not configured".
  ERP_SERVICE_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),

  FRONTEND_BASE_URL: z.string().url(),
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),

  SEARCH_PROVIDER: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["exa", "tavily", "none"]).default("none")),
  EXA_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
  TAVILY_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),

  DAILY_TOKEN_BUDGET_PER_USER: z.coerce.number().int().positive().default(600_000),
  MAX_TOOL_ROUNDS: z.coerce.number().int().positive().max(20).default(8),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
}).superRefine((env, ctx) => {
  const provider = env.LLM_PROVIDER ?? (env.OPENAI_API_KEY ? "openai" : "anthropic");
  const keyName = provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
  if (!env[keyName]) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [keyName],
      message: `${keyName} is required (LLM provider: ${provider}). Set OPENAI_API_KEY or ANTHROPIC_API_KEY.`,
    });
  }
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error("Invalid environment configuration:");
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
  }
  cached = parsed.data;
  return cached;
}

/** Redacted summary safe to log at boot: names + set/unset only, never values. */
export function redactedSummary(env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    out[k] = v === undefined || v === "" ? "unset" : Array.isArray(v) ? `set (${v.length} items)` : "set";
  }
  return out;
}
