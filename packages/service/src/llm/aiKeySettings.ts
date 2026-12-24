/**
 * The AI key a super admin saves in the ERP (Settings > Profile). It overrides the key in .env,
 * and takes effect at once without a restart.
 *
 * Stored encrypted (AES-256-GCM) in the chat database. The encryption key is derived from
 * JWT_SECRET_BACKEND, which is never in the database, so a database copy alone does not reveal it.
 * Changing JWT_SECRET_BACKEND makes the saved key unreadable: it must then be entered again.
 * The key is never returned by the API; only its last 4 characters are.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";
import { resolveLlmConfig, type LlmConfig, type LlmEnv, type LlmProvider } from "./openai.js";

const SETTING_KEY = "ai_key";
/** Limits how long another running copy of the service keeps using the previous key. */
const CACHE_MS = 30_000;

interface SavedKey {
  provider: LlmProvider;
  apiKey: string;
}

export interface AiKeyStatus {
  configured: boolean;
  /** saved = entered in the ERP, server = from the server's .env */
  source: "saved" | "server" | null;
  provider: LlmProvider | null;
  last4: string | null;
  updatedAt: string | null;
  /** A key was saved but can no longer be decrypted (JWT_SECRET_BACKEND changed). */
  needsReentry: boolean;
}

function encryptionKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "passary-chatbot", "ai-key-v1", 32));
}

export function encryptSetting(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
}

export function decryptSetting(stored: string, secret: string): string | null {
  try {
    const [version, iv, tag, data] = stored.split(".");
    if (version !== "v1" || !iv || !tag || !data) return null;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), Buffer.from(iv, "base64"), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Models for a provider: the .env choice if there is one, otherwise the defaults. */
function configFor(env: LlmEnv, { provider, apiKey }: SavedKey): LlmConfig {
  return provider === "anthropic"
    ? resolveLlmConfig({ ...env, LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: apiKey })
    : resolveLlmConfig({ ...env, LLM_PROVIDER: "openai", OPENAI_API_KEY: apiKey });
}

function serverConfig(env: LlmEnv): LlmConfig | null {
  try {
    return resolveLlmConfig(env);
  } catch {
    return null;
  }
}

export function createAiKeySettings(deps: { env: LlmEnv & { JWT_SECRET_BACKEND: string }; chat: ChatClient }) {
  let cache: { at: number; saved: SavedKey | null; updatedAt: Date | null; unreadable: boolean } | null = null;

  async function load() {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache;
    const row = await deps.chat.appSetting.findUnique({ where: { key: SETTING_KEY } });
    const plain = row ? decryptSetting(row.value, deps.env.JWT_SECRET_BACKEND) : null;
    cache = {
      at: Date.now(),
      saved: plain ? (JSON.parse(plain) as SavedKey) : null,
      updatedAt: row?.updatedAt ?? null,
      unreadable: !!row && !plain,
    };
    return cache;
  }

  return {
    /** The provider, key and models to use now, or null when no key is set anywhere. */
    async config(): Promise<LlmConfig | null> {
      const { saved } = await load();
      return saved ? configFor(deps.env, saved) : serverConfig(deps.env);
    },

    async status(): Promise<AiKeyStatus> {
      cache = null;
      const { saved, updatedAt, unreadable } = await load();
      const active = saved ? configFor(deps.env, saved) : serverConfig(deps.env);
      return {
        configured: !!active,
        source: saved ? "saved" : active ? "server" : null,
        provider: active?.provider ?? null,
        last4: active ? active.apiKey.slice(-4) : null,
        updatedAt: saved && updatedAt ? updatedAt.toISOString() : null,
        needsReentry: unreadable,
      };
    },

    configFor: (key: SavedKey) => configFor(deps.env, key),

    async save(key: SavedKey, loginId: number): Promise<void> {
      const value = encryptSetting(JSON.stringify(key), deps.env.JWT_SECRET_BACKEND);
      await deps.chat.appSetting.upsert({
        where: { key: SETTING_KEY },
        create: { key: SETTING_KEY, value, updatedByLoginId: loginId },
        update: { value, updatedByLoginId: loginId },
      });
      cache = null;
    },

    async remove(): Promise<void> {
      await deps.chat.appSetting.deleteMany({ where: { key: SETTING_KEY } });
      cache = null;
    },
  };
}

export type KeyCheck = "ok" | "rejected" | "no_model_access" | "unreachable";

/** Asks the provider whether the key is valid and may use both models. Free: no tokens are used. */
export async function checkKey(config: LlmConfig): Promise<KeyCheck> {
  const base = config.provider === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com";
  const headers: Record<string, string> =
    config.provider === "anthropic"
      ? { "x-api-key": config.apiKey, "anthropic-version": "2023-06-01" }
      : { Authorization: `Bearer ${config.apiKey}` };
  for (const model of new Set([config.model, config.classifierModel])) {
    let status: number;
    try {
      const res = await fetch(`${base}/v1/models/${encodeURIComponent(model)}`, { headers, signal: AbortSignal.timeout(10_000) });
      status = res.status;
    } catch {
      return "unreachable";
    }
    if (status === 401) return "rejected";
    if (status === 403 || status === 404) return "no_model_access";
    if (status !== 200) return "unreachable";
  }
  return "ok";
}

/** The provider refused the key itself or the account has no credit: users cannot fix this. */
export function isKeyProblem(err: unknown): boolean {
  const e = err as { status?: number; code?: string; message?: string } | null;
  if (e?.status === 401 || e?.status === 403) return true;
  return e?.code === "insufficient_quota" || /credit balance is too low|insufficient_quota/i.test(e?.message ?? "");
}

export const AI_KEY_PREFIX: Record<LlmProvider, string> = { anthropic: "sk-ant-", openai: "sk-" };
