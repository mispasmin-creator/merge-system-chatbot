/**
 * Claude (Anthropic Messages API) backend, exposed through the SAME surface the
 * service already uses from the OpenAI SDK:
 *   - client.chat.completions.create(req, { signal })   (streaming and non-streaming)
 *   - client.beta.chat.completions.parse(req)           (the classifier's structured output)
 *
 * agentLoop.ts, classify.ts and the routes therefore stay provider-agnostic: they
 * keep speaking OpenAI-shaped messages/tools, and this adapter translates to and
 * from Anthropic's format. Plain `fetch` (no extra dependency, so the lockfile and
 * Docker image are unchanged). Only the subset of the OpenAI shape this service
 * actually uses is implemented.
 */

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_RETRIES = 2;

// ── Types (loose on purpose: we only touch what this service uses) ───────────
type OaiToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type OaiMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content?: string | null; tool_calls?: OaiToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

interface OaiTool {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

interface OaiRequest {
  model: string;
  messages: OaiMessage[];
  tools?: OaiTool[];
  max_completion_tokens?: number;
  stream?: boolean;
  stream_options?: unknown;
  response_format?: { type: string; json_schema?: { name: string; schema: Record<string, unknown> } };
}

type AnthropicBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string };
interface AnthropicMessage {
  role: "user" | "assistant";
  content: AnthropicBlock[];
}

export class AnthropicApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(`Anthropic API error (${status}): ${message}`);
    this.name = "AnthropicApiError";
  }
}

// ── Request translation ──────────────────────────────────────────────────────
export function toAnthropicMessages(messages: OaiMessage[]): { system: string; messages: AnthropicMessage[] } {
  const systemParts: string[] = [];
  const out: AnthropicMessage[] = [];

  const push = (role: "user" | "assistant", blocks: AnthropicBlock[]) => {
    if (blocks.length === 0) return;
    const last = out[out.length - 1];
    // Anthropic wants alternating turns; merge consecutive same-role messages.
    // (tool_result blocks stay first in a user turn because they are pushed first.)
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };

  for (const m of messages) {
    if (m.role === "system") {
      systemParts.push(m.content);
    } else if (m.role === "user") {
      push("user", m.content ? [{ type: "text", text: m.content }] : []);
    } else if (m.role === "assistant") {
      const blocks: AnthropicBlock[] = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const tc of m.tool_calls ?? []) {
        let input: unknown = {};
        try {
          input = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          input = {};
        }
        blocks.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
      }
      push("assistant", blocks);
    } else if (m.role === "tool") {
      push("user", [{ type: "tool_result", tool_use_id: m.tool_call_id, content: m.content }]);
    }
  }

  // The conversation must start with a user turn.
  if (out.length === 0 || out[0]!.role !== "user") {
    out.unshift({ role: "user", content: [{ type: "text", text: "(start)" }] });
  }
  return { system: systemParts.join("\n\n"), messages: out };
}

function mapStopReason(reason: string | null | undefined): string {
  switch (reason) {
    case "tool_use":
      return "tool_calls";
    case "max_tokens":
      return "length";
    case "end_turn":
    case "stop_sequence":
    case null:
    case undefined:
      return "stop";
    default:
      return reason;
  }
}

function buildBody(req: OaiRequest, stream: boolean): Record<string, unknown> {
  const { system, messages } = toAnthropicMessages(req.messages);
  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.max_completion_tokens ?? 1024,
    messages,
  };
  if (system) body.system = system;
  if (stream) body.stream = true;

  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools.map((t) => ({
      name: t.function.name,
      description: t.function.description ?? "",
      input_schema: t.function.parameters ?? { type: "object", properties: {} },
    }));
  } else if (req.response_format?.type === "json_schema" && req.response_format.json_schema) {
    // Structured output (classifier): force a single tool call whose input is the JSON object.
    const { name, schema } = req.response_format.json_schema;
    const { $schema: _drop, ...inputSchema } = schema as Record<string, unknown>;
    body.tools = [{ name, description: "Return the structured result.", input_schema: inputSchema }];
    body.tool_choice = { type: "tool", name };
  }
  return body;
}

// ── HTTP with retry ──────────────────────────────────────────────────────────
async function post(apiKey: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify(body),
        signal,
      });
      if (res.ok) return res;
      const text = await res.text().catch(() => "");
      let msg = text.slice(0, 300);
      try {
        msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? msg;
      } catch {
        /* keep raw text */
      }
      const err = new AnthropicApiError(res.status, msg);
      // Retry only transient failures: rate limit, server error, overloaded (529).
      if (![408, 429, 500, 502, 503, 504, 529].includes(res.status) || attempt === MAX_RETRIES) throw err;
      lastErr = err;
    } catch (err) {
      if (signal?.aborted || err instanceof AnthropicApiError || attempt === MAX_RETRIES) throw err;
      lastErr = err; // network error: retry
    }
    await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
  }
  throw lastErr;
}

// ── Response translation ─────────────────────────────────────────────────────
interface AnthropicResponse {
  content: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
  stop_reason?: string | null;
  usage?: { input_tokens?: number; output_tokens?: number };
}

function toOaiCompletion(res: AnthropicResponse, forcedToolName?: string) {
  let text = "";
  const toolCalls: OaiToolCall[] = [];
  let parsed: unknown = null;
  for (const block of res.content ?? []) {
    if (block.type === "text") text += block.text ?? "";
    else if (block.type === "tool_use") {
      if (forcedToolName && block.name === forcedToolName) parsed = block.input;
      else
        toolCalls.push({
          id: block.id ?? "",
          type: "function",
          function: { name: block.name ?? "", arguments: JSON.stringify(block.input ?? {}) },
        });
    }
  }
  const inTok = res.usage?.input_tokens ?? 0;
  const outTok = res.usage?.output_tokens ?? 0;
  return {
    choices: [
      {
        message: {
          role: "assistant" as const,
          content: text || null,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
          parsed,
        },
        finish_reason: mapStopReason(res.stop_reason),
      },
    ],
    usage: { prompt_tokens: inTok, completion_tokens: outTok, total_tokens: inTok + outTok },
  };
}

async function* streamChunks(res: Response) {
  if (!res.body) throw new AnthropicApiError(502, "empty stream body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let stopReason: string | null = null;
  let toolIndex = -1;
  const blockToTool = new Map<number, number>();

  const handle = function* (data: string) {
    let ev: any;
    try {
      ev = JSON.parse(data);
    } catch {
      return;
    }
    switch (ev.type) {
      case "message_start":
        inputTokens = ev.message?.usage?.input_tokens ?? 0;
        outputTokens = ev.message?.usage?.output_tokens ?? 0;
        break;
      case "content_block_start":
        if (ev.content_block?.type === "tool_use") {
          toolIndex += 1;
          blockToTool.set(ev.index, toolIndex);
          yield {
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: toolIndex, id: ev.content_block.id, function: { name: ev.content_block.name, arguments: "" } },
                  ],
                },
                finish_reason: null,
              },
            ],
          };
        }
        break;
      case "content_block_delta":
        if (ev.delta?.type === "text_delta") {
          yield { choices: [{ delta: { content: ev.delta.text }, finish_reason: null }] };
        } else if (ev.delta?.type === "input_json_delta") {
          const idx = blockToTool.get(ev.index);
          if (idx !== undefined) {
            yield {
              choices: [
                { delta: { tool_calls: [{ index: idx, function: { arguments: ev.delta.partial_json ?? "" } }] }, finish_reason: null },
              ],
            };
          }
        }
        break;
      case "message_delta":
        stopReason = ev.delta?.stop_reason ?? stopReason;
        outputTokens = ev.usage?.output_tokens ?? outputTokens;
        break;
      case "error":
        throw new AnthropicApiError(500, ev.error?.message ?? "stream error");
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const dataLine = frame
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("");
      if (dataLine) yield* handle(dataLine);
    }
  }

  // Final chunks: finish reason, then usage (mirrors OpenAI's include_usage chunk).
  yield { choices: [{ delta: {}, finish_reason: mapStopReason(stopReason) }] };
  yield {
    choices: [],
    usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens, total_tokens: inputTokens + outputTokens },
  };
}

// ── Public: an object shaped like the parts of the OpenAI client we use ──────
export function createAnthropicClient(apiKey: string) {
  async function create(req: OaiRequest, opts?: { signal?: AbortSignal }): Promise<any> {
    if (req.stream) {
      const res = await post(apiKey, buildBody(req, true), opts?.signal);
      return streamChunks(res);
    }
    const res = await post(apiKey, buildBody(req, false), opts?.signal);
    return toOaiCompletion((await res.json()) as AnthropicResponse);
  }

  async function parse(req: OaiRequest, opts?: { signal?: AbortSignal }): Promise<any> {
    const forced = req.response_format?.json_schema?.name;
    const res = await post(apiKey, buildBody(req, false), opts?.signal);
    return toOaiCompletion((await res.json()) as AnthropicResponse, forced);
  }

  return { chat: { completions: { create } }, beta: { chat: { completions: { parse } } } };
}
