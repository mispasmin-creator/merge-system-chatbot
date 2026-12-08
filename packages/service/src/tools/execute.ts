/**
 * The single execution path every tool call goes through: validate args (Zod,
 * strict) → run the handler (which internally calls applyFirmScope + a
 * repos/*.repo.ts method) → scan output → record the audit row. This is guard
 * layer 2 (arg validation) and layer 7 (audit) from CLAUDE.md's guardrail table
 * meeting in one place; layers 3/4/6 live in base.repo.ts / outputScan.ts /
 * grounding.ts respectively and are invoked from here too.
 */
import type { PrismaClient as ErpClient } from "../../generated/erp-client/index.js";
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";
import type Redis from "ioredis";
import type { Scope } from "../scope/resolveScope.js";
import type { ErpApiClientConfig } from "../erpApi/client.js";
import type { ReportArtifactMeta } from "../reports/artifacts.js";
import { getTool } from "./registry.js";
import { scanOutputForLeaks } from "../guard/outputScan.js";

export interface ToolContext {
  scope: Scope;
  erp: ErpClient;
  chat: ChatClient;
  redis: Redis | null;
  /**
   * Config for erpApi/*.ts's HTTP proxy calls (inventory stock, etc.) — carries
   * ERP_SERVICE_TOKEN, never the calling user's own JWT. See erpApi/client.ts.
   */
  erpApiConfig: ErpApiClientConfig;
  /** Populated by generate_report to reference this turn's tool results by id — never re-queried. */
  resultSets: Map<string, unknown>;
  /** Optional map of resultSetId -> source tool name for cross-turn report metadata. */
  resultSetSources?: Map<string, string>;
  /** Current conversation ID, used to associate generated reports for follow-up retrieval. */
  conversationId?: string;
  /** Report artifacts generated or retrieved during this turn, emitted as SSE `artifact` events. */
  generatedArtifacts?: ReportArtifactMeta[];
  requestId: string;
}

export interface ToolCallRecord {
  name: string;
  argsRedacted: unknown;
  rowCount: number | null;
  truncated: boolean;
  durationMs: number;
  firmPredicateApplied: unknown;
  errorCode: string | null;
}

export class ToolNotFoundError extends Error {
  constructor(name: string) {
    super(`Unknown tool "${name}" — this must never happen if buildToolset() is wired correctly, ` +
      `since the model can only call tools it was given.`);
    this.name = "ToolNotFoundError";
  }
}

export class ToolNotInScopeError extends Error {
  constructor(name: string) {
    super(`Tool "${name}" is not in the caller's frozen toolset for this request.`);
    this.name = "ToolNotInScopeError";
  }
}

export interface ExecuteResult {
  ok: boolean;
  data?: unknown;
  error?: string;
  record: ToolCallRecord;
}

/**
 * `allowedToolNames` MUST be the exact set computed by toolsForScope() at the
 * start of THIS request (see llm/agentLoop.ts) — passing the full registry
 * here would defeat Invariant #2 even though buildToolset() already trimmed
 * what the MODEL sees; this is the second, independent check on the
 * execution side, so a bug in the OpenAI tool list construction cannot alone
 * cause a leak.
 */
export async function executeTool(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolContext,
  allowedToolNames: ReadonlySet<string>
): Promise<ExecuteResult> {
  const start = performance.now();
  const tool = getTool(toolName);

  if (!tool) {
    const record: ToolCallRecord = {
      name: toolName,
      argsRedacted: null,
      rowCount: null,
      truncated: false,
      durationMs: performance.now() - start,
      firmPredicateApplied: null,
      errorCode: "TOOL_NOT_FOUND",
    };
    return { ok: false, error: `Unknown tool "${toolName}".`, record };
  }

  if (!allowedToolNames.has(toolName)) {
    const record: ToolCallRecord = {
      name: toolName,
      argsRedacted: null,
      rowCount: null,
      truncated: false,
      durationMs: performance.now() - start,
      firmPredicateApplied: null,
      errorCode: "TOOL_NOT_IN_SCOPE",
    };
    return { ok: false, error: `Tool "${toolName}" is not available for your access level.`, record };
  }

  const parsed = tool.argsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    const record: ToolCallRecord = {
      name: toolName,
      argsRedacted: redactArgs(rawArgs),
      rowCount: null,
      truncated: false,
      durationMs: performance.now() - start,
      firmPredicateApplied: null,
      errorCode: "INVALID_ARGS",
    };
    return { ok: false, error: `Invalid arguments: ${parsed.error.message}`, record };
  }

  try {
    const result = await tool.handler(parsed.data, ctx);
    const leakCheck = scanOutputForLeaks(result, ctx.scope);
    if (!leakCheck.ok) {
      // A leak here means a tool handler bug slipped past applyFirmScope — this
      // must be treated as a security incident, not a normal error path.
      const record: ToolCallRecord = {
        name: toolName,
        argsRedacted: redactArgs(parsed.data),
        rowCount: extractRowCount(result),
        truncated: extractTruncated(result),
        durationMs: performance.now() - start,
        firmPredicateApplied: null,
        errorCode: "SCOPE_VIOLATION",
      };
      return { ok: false, error: "Internal error — response withheld for a scope-safety check.", record };
    }

    const record: ToolCallRecord = {
      name: toolName,
      argsRedacted: redactArgs(parsed.data),
      rowCount: extractRowCount(result),
      truncated: extractTruncated(result),
      durationMs: performance.now() - start,
      firmPredicateApplied: extractFirmPredicate(result),
      errorCode: null,
    };
    return { ok: true, data: result, record };
  } catch (err) {
    const record: ToolCallRecord = {
      name: toolName,
      argsRedacted: redactArgs(parsed.data),
      rowCount: null,
      truncated: false,
      durationMs: performance.now() - start,
      firmPredicateApplied: null,
      errorCode: err instanceof Error ? err.constructor.name : "UnknownError",
    };
    return { ok: false, error: err instanceof Error ? err.message : String(err), record };
  }
}

/** Strips free-text fields from args before they reach the audit log / any log stream. */
function redactArgs(args: unknown): unknown {
  if (typeof args !== "object" || args === null) return args;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    // Free-text search/query params are redacted; structured filters (enums, ids, dates) are kept
    // because they're the useful part of the audit trail (CLAUDE.md: "the firm predicate actually applied").
    out[k] = k === "query" || k === "search" || k === "freeText" ? "[redacted]" : v;
  }
  return out;
}

function extractRowCount(result: unknown): number | null {
  if (typeof result === "object" && result !== null && "rowCount" in result) {
    return (result as { rowCount: number }).rowCount;
  }
  if (Array.isArray((result as { rows?: unknown[] })?.rows)) {
    return (result as { rows: unknown[] }).rows.length;
  }
  return null;
}

function extractTruncated(result: unknown): boolean {
  return Boolean((result as { truncated?: boolean } | null)?.truncated);
}

function extractFirmPredicate(result: unknown): unknown {
  return (result as { _firmPredicateDebug?: unknown } | null)?._firmPredicateDebug ?? null;
}
