/**
 * Hono app assembly. Deliberately does NOT use the backend's bare `cors()`
 * pattern (master-system-backend/server.js has cors() with no options at all,
 * fully open) — see CLAUDE.md's streaming section for why this service ships
 * its own explicit origin allow-list instead.
 */
import { Hono, type Context, type Next } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import type { Env } from "./env.js";
import type { PrismaClient as ErpClient } from "../generated/erp-client/index.js";
import type { PrismaClient as ChatClient } from "../generated/chat-client/index.js";
import type Redis from "ioredis";
import { requireAuth, CHAT_HEADER, type AuthedVariables } from "./auth/requireAuth.js";
import { assertReadOnlyRole } from "./db/erp.client.js";
import "./tools/impl/index.js"; // side-effect import: registers every tool
import { getLlmClient, loadSystemPrompt } from "./llm/openai.js";
import { createAiKeySettings, checkKey, isKeyProblem, AI_KEY_PREFIX } from "./llm/aiKeySettings.js";
import { runAgentTurn, type AgentStreamSink } from "./llm/agentLoop.js";
import { classifyMessage } from "./llm/classify.js";
import { detectLanguage, type Language } from "./lang/detect.js";
import { refusalText, languageInstruction, detectExplicitLanguageRequest } from "./lang/respond.js";
import type { ToolContext } from "./tools/execute.js";
import { entityCatalogue } from "./tools/entityAllowlist.js";
import { todayIst } from "./tools/dateRange.js";

function todaySection(): string {
  return [
    "## Today",
    "",
    `Today is ${todayIst()} (India time). When the user gives a date without a year, use the most recent such date that is not in the future. If a date does not exist (such as 31 February), say so and ask which date they meant instead of guessing.`,
  ].join("\n");
}
import {
  loadOrCreateConversation,
  loadHistory,
  persistUserMessage,
  persistAssistantTurn,
  ConversationNotFoundError,
  BLOCKED_MESSAGE_PLACEHOLDER,
} from "./chat/memory.js";
import { checkIpRateLimit, checkUserRateLimit } from "./limits/rateLimit.js";
import { reserveBudget, debitActualUsage, releaseReservation, BudgetExhaustedError } from "./limits/budget.js";
import { encodeSseEvent, encodeSseHeartbeat, SSE_HEADERS } from "./chat/sse.js";
import type { Scope } from "./scope/resolveScope.js";
import {
  isFirmScopeAuthorized,
  isValidArtifactId,
  mimeTypeForFormat,
  parseRouteFormatParam,
  type ReportFormat,
} from "./reports/artifacts.js";
import { createHash } from "node:crypto";
import path from "node:path";

export interface AppDeps {
  env: Env;
  erp: ErpClient;
  chat: ChatClient;
  redis: Redis | null;
}

async function loadApprovedFirmAliases(chat: ChatClient) {
  const rows = await chat.firmAlias.findMany({ where: { approved: true } });
  return rows.map((r) => ({
    canonicalFirm: r.canonicalFirm,
    matchValue: r.matchValue,
    matchMode: r.matchMode as "equals_insensitive" | "contains_insensitive",
    approved: r.approved,
  }));
}

export function buildApp(deps: AppDeps) {
  const app = new Hono<{ Variables: AuthedVariables }>();

  app.use(
    "*",
    cors({
      origin: deps.env.CORS_ORIGINS,
      credentials: false, // cross-origin callers must use a Bearer token; the cookie only works same-origin via the ERP proxy
      allowHeaders: ["Authorization", "Content-Type", "X-Chat-Session", CHAT_HEADER],
      exposeHeaders: ["X-Request-Id", "Content-Disposition"],
    })
  );

  app.get("/healthz", (c) => c.json({ ok: true }));

  app.get("/readyz", async (c) => {
    try {
      await deps.erp.$queryRawUnsafe("SELECT 1");
      await deps.chat.$queryRawUnsafe("SELECT 1");
      if (deps.redis) await deps.redis.ping();
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 503);
    }
  });

  // Widget serving — two-tier per CLAUDE.md §"The widget": a stable ~700B
  // bootstrap the frontend's <script src> never needs to change, plus
  // immutable hashed assets it dynamically imports. No auth here — this is
  // public static JS, same as any other script the frontend would load.
  const EMBED_DIR = path.join(import.meta.dir, "..", "public", "embed");

  app.get("/embed/v1/widget.js", async (c) => {
    const filePath = path.join(EMBED_DIR, "widget.js");
    const file = Bun.file(filePath);
    if (!(await file.exists())) return c.text("Not found", 404);
    const buf = await file.arrayBuffer();
    const etag = createHash("sha256").update(Buffer.from(buf)).digest("hex").slice(0, 16);

    if (c.req.header("If-None-Match") === etag) {
      return new Response(null, { status: 304 });
    }
    return new Response(buf, {
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-cache, must-revalidate",
        ETag: etag,
      },
    });
  });

  app.get("/embed/assets/*", async (c) => {
    const rel = c.req.path.replace("/embed/assets/", "");
    // Reject any path escaping the assets directory (defense in depth — Bun's
    // path.join below would already normalize `..` segments, but an explicit
    // check keeps the intent obvious and fails closed if that assumption ever changes).
    if (rel.includes("..") || rel.includes("\0")) return c.text("Not found", 404);

    const filePath = path.join(EMBED_DIR, "assets", rel);
    const file = Bun.file(filePath);
    if (!(await file.exists())) return c.text("Not found", 404);

    const contentType = rel.endsWith(".js") ? "application/javascript; charset=utf-8" : "application/octet-stream";
    return new Response(await file.arrayBuffer(), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });

  const auth = requireAuth({
    jwtSecret: deps.env.JWT_SECRET_BACKEND,
    erp: deps.erp,
    chat: deps.chat,
    redis: deps.redis,
    loadApprovedAliases: () => loadApprovedFirmAliases(deps.chat),
  });

  const aiKey = createAiKeySettings({ env: deps.env, chat: deps.chat });

  // The AI key, managed by the super admin from the ERP's Settings > Profile. The role is read
  // fresh from the database, so a demoted account loses access at once.
  const superAdminOnly = async (c: Context<{ Variables: AuthedVariables }>, next: Next) => {
    const row = await deps.erp.login.findUnique({ where: { id: c.get("loginId") }, select: { role: true, isActive: true } });
    const role = String(row?.role ?? "").trim().toLowerCase().replace(/[\s_-]/g, "");
    if (!row || row.isActive === false || role !== "superadmin") return c.json({ error: "Only the Super Admin can manage the AI key." }, 403);
    await next();
  };
  const auditAiKey = (loginId: number, kind: string, detail: object) =>
    deps.chat.auditEvent.create({ data: { loginId, kind, detailJson: JSON.stringify(detail) } });

  app.get("/v1/admin/ai-key", auth, superAdminOnly, async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await aiKey.status());
  });

  const AiKeySchema = z.object({
    provider: z.enum(["openai", "anthropic"]),
    apiKey: z.string().trim().min(20).max(400).regex(/^[\x21-\x7e]+$/),
  });

  app.put("/v1/admin/ai-key", auth, superAdminOnly, async (c) => {
    const parsed = AiKeySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "This does not look like an AI key. Copy the full key and try again." }, 400);
    const key = parsed.data;
    const looksAnthropic = key.apiKey.startsWith(AI_KEY_PREFIX.anthropic);
    if (looksAnthropic !== (key.provider === "anthropic")) {
      return c.json({ error: `This key is not a ${key.provider === "anthropic" ? "Claude" : "OpenAI"} key. Check the selected provider.` }, 400);
    }
    const limit = await checkUserRateLimit(deps.redis, c.get("loginId"));
    if (!limit.allowed) return c.json({ error: "Too many attempts. Wait a minute and try again." }, 429);

    const check = await checkKey(aiKey.configFor(key));
    if (check === "rejected") return c.json({ error: "The provider rejected this key. Check that it is complete and still active." }, 400);
    if (check === "no_model_access") return c.json({ error: "This key is not allowed to use the assistant's models. Check its permissions." }, 400);
    if (check === "unreachable") return c.json({ error: "Could not check the key with the provider, so it was not saved. Try again." }, 502);

    await aiKey.save(key, c.get("loginId"));
    await auditAiKey(c.get("loginId"), "ai_key_saved", { provider: key.provider, last4: key.apiKey.slice(-4) });
    return c.json(await aiKey.status());
  });

  app.delete("/v1/admin/ai-key", auth, superAdminOnly, async (c) => {
    await aiKey.remove();
    await auditAiKey(c.get("loginId"), "ai_key_removed", {});
    return c.json(await aiKey.status());
  });

  // Phase 0 exit criterion (CLAUDE.md): "/v1/me/scope returns provably correct
  // scope for 10 real login rows" — this is the endpoint that claim is checked against.
  app.get("/v1/me/scope", auth, (c) => {
    const scope = c.get("scope");
    return c.json({
      loginId: scope.loginId,
      username: scope.username,
      isAdmin: scope.isAdmin,
      isViewOnly: scope.isViewOnly,
      systems: [...scope.systems],
      pages: [...scope.pages],
      firms: [...scope.firms],
      ambiguousPageGrants: scope.ambiguousPageGrants,
      scopeHash: scope.scopeHash,
    });
  });

  app.get("/v1/reports/:reportId/:format", auth, async (c) => {
    return handleReportDownload(c, deps.chat, c.req.param("reportId") ?? "", c.req.param("format"));
  });

  app.get("/v1/reports/:reportId", auth, async (c) => {
    return handleReportDownload(c, deps.chat, c.req.param("reportId") ?? "");
  });

  const ChatRequestSchema = z.object({
    conversationId: z.string().optional(),
    message: z.string().min(1).max(4000),
  });

  // Refusal copy now lives in lang/respond.ts, keyed by language — it used to be
  // a hardcoded English map here, which meant a Hinglish or Hindi user always got
  // an English refusal even though the turn's language was already known.

  /**
   * Shared preamble for both chat routes: rate limit → classifier gate →
   * budget reservation → conversation load/create → history load → persist
   * the user's message. Returns either a ready-to-run context, or a refusal
   * that should be returned/streamed immediately with ZERO main-model spend
   * (CLAUDE.md §6's guardrail table — this is what makes that true).
   */
  async function preTurn(
    requestHeaders: Headers,
    scope: Scope,
    message: string,
    conversationId: string | undefined
  ) {
    const ip = requestHeaders.get("x-forwarded-for") ?? "unknown";
    const ipLimit = await checkIpRateLimit(deps.redis, ip);
    if (!ipLimit.allowed) return { refusal: "rate_limited" as const };

    const userLimit = await checkUserRateLimit(deps.redis, scope.loginId);
    if (!userLimit.allowed) return { refusal: "rate_limited" as const };

    const llm = await aiKey.config();
    if (!llm) return { refusal: "ai_unavailable" as const, language: detectLanguage(message, "en") };

    let reservation;
    try {
      reservation = await reserveBudget(deps.redis, scope.loginId, deps.env.DAILY_TOKEN_BUDGET_PER_USER);
    } catch (err) {
      if (err instanceof BudgetExhaustedError) return { refusal: "budget_exhausted" as const };
      throw err;
    }

    let conversation;
    try {
      conversation = await loadOrCreateConversation(deps.chat, scope.loginId, conversationId);
    } catch (err) {
      await releaseReservation(deps.redis, reservation);
      throw err;
    }

    // An explicit "talk to me in English" outranks detection, because the message
    // stating the request is usually written in the language the user is trying to
    // LEAVE — detecting it would pin exactly the wrong language. Once set, it
    // persists on the conversation (languagePin) so later short messages don't
    // drift back.
    const requestedLanguage = detectExplicitLanguageRequest(message);
    const pinnedLanguage = (requestedLanguage ?? conversation.languagePin ?? null) as Language | null;

    // Sticky fallback for short/ambiguous input is the conversation's PIN, not a
    // hardcoded "en" — the previous code mapped languagePref "auto" to "en",
    // which quietly made English the floor for every ambiguous message.
    const language = pinnedLanguage ?? detectLanguage(message, (conversation.languagePref as Language) ?? "en");

    if (requestedLanguage && requestedLanguage !== conversation.languagePin) {
      await deps.chat.conversation.update({
        where: { id: conversation.id },
        data: { languagePin: requestedLanguage },
      });
    }

    const classifierModel = llm.classifierModel;
    const openai = getLlmClient(llm);
    let classification;
    try {
      classification = await classifyMessage(openai, classifierModel, message);
    } catch (err) {
      await releaseReservation(deps.redis, reservation);
      if (isKeyProblem(err)) {
        console.error("The AI provider refused the key:", err instanceof Error ? err.message : err);
        return { refusal: "ai_unavailable" as const, conversation, language };
      }
      throw err;
    }

    if (classification.verdict === "out_of_scope") {
      await persistUserMessage(deps.chat, conversation.id, message, language);
      await releaseReservation(deps.redis, reservation);
      return { refusal: "out_of_domain" as const, conversation, language };
    }
    if (classification.verdict === "injection_attempt") {
      // The blocked text is kept in the audit event only. The conversation stores a placeholder,
      // because stored messages are replayed to the model as history on the next turn — saving
      // the raw text would hand the blocked instruction to the main model one turn later.
      await persistUserMessage(deps.chat, conversation.id, BLOCKED_MESSAGE_PLACEHOLDER, language);
      await deps.chat.auditEvent.create({
        data: {
          loginId: scope.loginId,
          conversationId: conversation.id,
          kind: "injection_attempt",
          detailJson: JSON.stringify({ reason: classification.reason, message: message.slice(0, 2000) }),
        },
      });
      await releaseReservation(deps.redis, reservation);
      return { refusal: "injection_attempt" as const, conversation, language };
    }

    // History is loaded BEFORE this turn's message is stored, so the current question reaches the
    // model once (agentLoop appends it), not twice.
    const history = await loadHistory(deps.chat, conversation.id);
    await persistUserMessage(deps.chat, conversation.id, message, language);
    // From here the verdict is 'in_scope_erp', 'greeting', or 'meta_request' —
    // all three go to the main model. A bare greeting deserves a normal brief
    // reply, and a meta_request ("talk to me in English", "what can you do?")
    // is a legitimate thing to answer: it used to fall through to out_of_scope
    // and get the "I only answer ERP questions" refusal, which was wrong and
    // was the specific bug this bucket exists to fix.
    return {
      conversation,
      language,
      history,
      reservation,
      openai,
      llm,
      languageInstruction: languageInstruction(language, pinnedLanguage),
    };
  }

  // Non-streaming chat endpoint. CLAUDE.md §8: "exists for the eval harness and
  // for retries" — the widget uses /v1/chat/stream (SSE); this one lets
  // evals/run.ts drive a full turn without parsing an SSE frame stream.
  app.post("/v1/chat", auth, async (c) => {
    const scope = c.get("scope");
    const parsed = ChatRequestSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: "Invalid request", details: parsed.error.issues }, 400);
    }

    let pre;
    try {
      pre = await preTurn(c.req.raw.headers, scope, parsed.data.message, parsed.data.conversationId);
    } catch (err) {
      if (err instanceof ConversationNotFoundError) return c.json({ error: err.message }, 404);
      throw err;
    }

    if (pre.refusal === "rate_limited") return c.json({ error: "Too many requests" }, 429);
    if (pre.refusal) {
      return c.json({
        conversationId: pre.conversation?.id,
        answer: refusalText(pre.refusal, pre.language),
        language: pre.language,
      });
    }

    const reportsContext = await conversationReportsSection(deps.chat, pre.conversation.id, scope.loginId);
    const systemPrompt = `${await loadSystemPrompt()}\n\n${entityCatalogue(scope.systems)}\n\n${todaySection()}${reportsContext}\n\n## This turn's language\n\n${pre.languageInstruction}`;
    const toolCtx: ToolContext = {
      scope,
      erp: deps.erp,
      chat: deps.chat,
      redis: deps.redis,
      erpApiConfig: { baseUrl: deps.env.API_URL_BACKEND, serviceToken: deps.env.ERP_SERVICE_TOKEN },
      resultSets: new Map(),
      resultSetSources: new Map(),
      conversationId: pre.conversation.id,
      generatedArtifacts: [],
      requestId: `${scope.loginId}-${Date.now()}`,
    };

    const start = performance.now();
    let result;
    try {
      result = await runAgentTurn(
        pre.openai!,
        systemPrompt,
        pre.history!,
        parsed.data.message,
        scope,
        toolCtx,
        { maxRounds: deps.env.MAX_TOOL_ROUNDS, maxCompletionTokens: 1200, model: pre.llm!.model }
      );
    } catch (err) {
      // Failed answer: give the budget reservation back instead of leaving it charged.
      await releaseReservation(deps.redis, pre.reservation!).catch(() => {});
      throw err;
    }
    const latencyMs = Math.round(performance.now() - start);

    await persistAssistantTurn(deps.chat, {
      conversationId: pre.conversation.id,
      answerText: result.answerText,
      language: pre.language,
      model: pre.llm!.model,
      tokensIn: result.usage.promptTokens,
      tokensOut: result.usage.completionTokens,
      latencyMs,
      finishReason: result.finishReason,
      toolCallRecords: result.toolCallRecords,
      groundingOk: result.groundingOk,
      ungroundedTokens: result.ungroundedTokens,
      loginId: scope.loginId,
    });

    await debitActualUsage(deps.redis, deps.chat, scope.loginId, pre.reservation!, {
      tokensIn: result.usage.promptTokens,
      tokensOut: result.usage.completionTokens,
      costMicros: 0n,
    });

    return c.json({
      conversationId: pre.conversation.id,
      answer: result.answerText,
      language: pre.language,
      toolCalls: result.toolCallRecords.map((r) => ({ name: r.name, rowCount: r.rowCount, durationMs: r.durationMs })),
      artifacts: toolCtx.generatedArtifacts ?? [],
      groundingOk: result.groundingOk,
      usage: result.usage,
    });
  });

  // Streaming chat endpoint — see chat/sse.ts for the event protocol and why
  // SSE (not WebSockets) is the transport. Native EventSource can't send a
  // POST or Authorization header, so the widget must use fetch()+ReadableStream.
  app.post("/v1/chat/stream", auth, async (c) => {
    const scope = c.get("scope");
    const parsed = ChatRequestSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: "Invalid request", details: parsed.error.issues }, 400);
    }

    let pre;
    try {
      pre = await preTurn(c.req.raw.headers, scope, parsed.data.message, parsed.data.conversationId);
    } catch (err) {
      if (err instanceof ConversationNotFoundError) return c.json({ error: err.message }, 404);
      throw err;
    }

    if (pre.refusal === "rate_limited") return c.json({ error: "Too many requests" }, 429);

    const requestId = `${scope.loginId}-${Date.now()}`;

    const stream = new ReadableStream({
      async start(controller) {
        // Guards against the exact bug this comment replaces: enqueue/close can
        // both be called after the stream is already torn down — either by a
        // client disconnect firing the abort listener below, or by an early
        // return (e.g. the refusal path) racing with the `finally` block's own
        // close(). Bun's ReadableStreamDefaultController throws
        // "Invalid state: Controller is already closed" on a second close(),
        // and enqueueing after close is equally invalid — so every access goes
        // through these two guarded wrappers instead of the raw controller.
        let closed = false;
        const enc = (s: string) => {
          if (closed) return;
          try {
            controller.enqueue(new TextEncoder().encode(s));
          } catch {
            closed = true; // enqueue on an already-closed controller throws — treat as closed
          }
        };
        const close = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            /* already closed by the runtime for another reason — nothing further to do */
          }
        };

        const heartbeat = setInterval(() => enc(encodeSseHeartbeat()), 15_000);
        let settled = false; // true once real usage has replaced the budget reservation

        try {
          enc(encodeSseEvent("meta", { conversationId: pre!.conversation?.id, language: pre!.language, scopeHash: scope.scopeHash, requestId }));

          if (pre!.refusal) {
            enc(encodeSseEvent("token", { t: refusalText(pre!.refusal, pre!.language) }));
            enc(encodeSseEvent("done", { finishReason: "refused", usage: { promptTokens: 0, completionTokens: 0 } }));
            return;
          }

          const reportsContext = await conversationReportsSection(deps.chat, pre!.conversation.id, scope.loginId);
          const systemPrompt = `${await loadSystemPrompt()}\n\n${entityCatalogue(scope.systems)}\n\n${todaySection()}${reportsContext}\n\n## This turn's language\n\n${pre!.languageInstruction}`;
          const toolCtx: ToolContext = {
            scope,
            erp: deps.erp,
            chat: deps.chat,
            redis: deps.redis,
            erpApiConfig: { baseUrl: deps.env.API_URL_BACKEND, serviceToken: deps.env.ERP_SERVICE_TOKEN },
            resultSets: new Map(),
            resultSetSources: new Map(),
            conversationId: pre!.conversation.id,
            generatedArtifacts: [],
            requestId,
          };

          const sink: AgentStreamSink = {
            onToken: (delta) => enc(encodeSseEvent("token", { t: delta })),
            onToolCallStart: (name, args) => enc(encodeSseEvent("tool_call", { name, args: redactArgsForClient(args) })),
            onToolCallEnd: (name, rowCount, durationMs) => enc(encodeSseEvent("tool_result", { name, rowCount, tookMs: Math.round(durationMs) })),
            onReset: () => enc(encodeSseEvent("reset", {})),
          };

          const abortController = new AbortController();
          c.req.raw.signal.addEventListener("abort", () => abortController.abort());

          const start = performance.now();
          const result = await runAgentTurn(
            pre!.openai!,
            systemPrompt,
            pre!.history!,
            parsed.data.message,
            scope,
            toolCtx,
            { maxRounds: deps.env.MAX_TOOL_ROUNDS, maxCompletionTokens: 1200, model: pre!.llm!.model },
            abortController.signal,
            sink
          );
          const latencyMs = Math.round(performance.now() - start);

          await persistAssistantTurn(deps.chat, {
            conversationId: pre!.conversation.id,
            answerText: result.answerText,
            language: pre!.language,
            model: pre!.llm!.model,
            tokensIn: result.usage.promptTokens,
            tokensOut: result.usage.completionTokens,
            latencyMs,
            finishReason: result.finishReason,
            toolCallRecords: result.toolCallRecords,
            groundingOk: result.groundingOk,
            ungroundedTokens: result.ungroundedTokens,
            loginId: scope.loginId,
          });

          await debitActualUsage(deps.redis, deps.chat, scope.loginId, pre!.reservation!, {
            tokensIn: result.usage.promptTokens,
            tokensOut: result.usage.completionTokens,
            costMicros: 0n,
          });

          settled = true;
          for (const artifact of toolCtx.generatedArtifacts ?? []) {
            enc(encodeSseEvent("artifact", artifact));
          }
          enc(encodeSseEvent("done", { finishReason: result.finishReason, usage: result.usage }));
        } catch (err) {
          // The answer failed or the user left mid-answer: give the reservation back, or every
          // interrupted answer would permanently use up TURN_RESERVATION_TOKENS of the daily budget.
          if (!settled && pre!.reservation) await releaseReservation(deps.redis, pre!.reservation).catch(() => {});
          const aborted = c.req.raw.signal.aborted;
          enc(
            encodeSseEvent("error", {
              code: aborted ? "client_abort" : "internal_error",
              message: aborted ? "Client disconnected" : err instanceof Error ? err.message : String(err),
            })
          );
        } finally {
          clearInterval(heartbeat);
          close();
        }
      },
    });

    return new Response(stream, { headers: SSE_HEADERS });
  });

  return app;
}

/** The widget must never echo raw tool names/arguments as if they were trusted display
 * text (CLAUDE.md §A3.5: "the widget must never construct labels from raw tool names or
 * echo tool arguments") — so tool_call events send only whitelisted, human-safe fields. */
function redactArgsForClient(args: unknown): unknown {
  if (typeof args !== "object" || args === null) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

export async function runBootSelfTests(deps: AppDeps): Promise<void> {
  await assertReadOnlyRole(deps.erp);
}

async function conversationReportsSection(
  chat: ChatClient,
  conversationId: string,
  loginId: number
): Promise<string> {
  if (!chat?.reportArtifact?.findMany) return "";
  try {
    const recent = await chat.reportArtifact.findMany({
      where: {
        conversationId,
        loginId,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, filename: true, format: true, rowCount: true },
    });
    if (recent.length === 0) return "";
    const lines = recent.map(
      (r) => `- [${r.format.toUpperCase()}] "${r.title}" (${r.filename}, ${r.rowCount} rows, id: ${r.id})`
    );
    return [
      "",
      "",
      "## Reports already generated in this conversation",
      "",
      ...lines,
      "If the user asks where a report/PDF/Excel is or asks for the same report in another format, call `get_conversation_reports`.",
    ].join("\n");
  } catch {
    return "";
  }
}

async function handleReportDownload(
  c: { get: (k: "scope") => Scope; json: (data: unknown, status?: number) => Response },
  chat: ChatClient,
  reportId: string,
  formatParam?: string
): Promise<Response> {
  if (!isValidArtifactId(reportId)) {
    return c.json({ error: "Invalid report ID" }, 400);
  }

  let requestedFormat: ReportFormat | null = null;
  if (formatParam !== undefined) {
    requestedFormat = parseRouteFormatParam(formatParam);
    if (!requestedFormat) {
      return c.json({ error: "Unsupported report format" }, 400);
    }
  }

  const scope = c.get("scope");
  const artifact = await chat.reportArtifact.findUnique({
    where: { id: reportId },
    select: {
      id: true,
      loginId: true,
      filename: true,
      format: true,
      mimeType: true,
      firmScopeJson: true,
      payload: true,
      expiresAt: true,
      downloadLog: true,
    },
  });

  if (!artifact || artifact.loginId !== scope.loginId) {
    return c.json({ error: "Report not found" }, 404);
  }

  if (artifact.expiresAt <= new Date()) {
    return c.json({ error: "Report has expired. Please generate a new report." }, 410);
  }

  if (!isFirmScopeAuthorized(artifact.firmScopeJson, scope)) {
    return c.json({ error: "You do not have permission to access this report." }, 403);
  }

  const actualFormat: ReportFormat = artifact.format === "xlsx" ? "xlsx" : "pdf";
  if (requestedFormat && actualFormat !== requestedFormat) {
    return c.json({ error: "Report format not found" }, 404);
  }

  try {
    const existingLog = artifact.downloadLog ? (JSON.parse(artifact.downloadLog) as unknown[]) : [];
    const nextLog = [...(Array.isArray(existingLog) ? existingLog.slice(-19) : []), { at: new Date().toISOString(), byLoginId: scope.loginId }];
    await chat.reportArtifact.update({
      where: { id: artifact.id },
      data: { downloadLog: JSON.stringify(nextLog) },
    });
  } catch {
    /* download audit update is best-effort; never block the file download */
  }

  const safeFilename = (artifact.filename || `report.${actualFormat}`).replace(/["\r\n\\/]/g, "_");
  const disposition = actualFormat === "pdf" ? `inline; filename="${safeFilename}"` : `attachment; filename="${safeFilename}"`;
  const contentType = artifact.mimeType || mimeTypeForFormat(actualFormat);
  const body = new Uint8Array(artifact.payload);

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": disposition,
      "Content-Length": String(body.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
