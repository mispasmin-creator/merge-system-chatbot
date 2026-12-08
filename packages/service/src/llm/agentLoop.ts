/**
 * The OpenAI tool-calling loop. Ties together:
 *   - buildToolset(scope)   → Invariant #2, frozen for this call
 *   - executeTool()          → validates args, runs the handler, scans output
 *   - guard/injection.ts     → wraps tool results before they re-enter context
 *   - guard/grounding.ts     → checked on the FINAL answer before it's returned
 *
 * Caps (CLAUDE.md §11): MAX_TOOL_ROUNDS rounds, a wall-clock budget, and a
 * completion-token cap are all enforced here, not left to the model's judgment.
 */
import type OpenAI from "openai";
import type { Scope } from "../scope/resolveScope.js";
import { buildToolset } from "../tools/buildToolset.js";
import { executeTool, type ToolContext, type ToolCallRecord } from "../tools/execute.js";
import { wrapToolResultForModel } from "../guard/injection.js";
import { checkGrounding } from "../guard/grounding.js";
import { todayIst } from "../tools/dateRange.js";

export interface AgentLoopOptions {
  maxRounds: number;
  maxCompletionTokens: number;
  model: string;
}

/**
 * Optional streaming sink. When provided, runAgentTurn switches the
 * completions call to `stream: true` and emits token deltas plus tool-call
 * lifecycle events as they happen — used by chat/routes.ts's SSE endpoint.
 * Omitting it (the /v1/chat non-streaming path, used by the eval harness and
 * for retries) makes this exactly the original non-streaming call. One
 * implementation serves both transports rather than duplicating the loop.
 */
export interface AgentStreamSink {
  onToken: (delta: string) => void;
  onToolCallStart: (name: string, args: unknown) => void;
  onToolCallEnd: (name: string, rowCount: number | null, durationMs: number) => void;
  /** Discard everything streamed so far for this answer (grounding check failed; a retry or safe fallback follows). */
  onReset?: () => void;
}

/** Shown instead of an answer that still contains figures/IDs not found in any tool result. */
export const UNGROUNDED_FALLBACK =
  "I couldn't verify the figures for this answer against your ERP data, so I'm not showing it. " +
  "Please try rephrasing or narrowing the question (for example, name the firm or the page).";

export interface AgentTurnResult {
  answerText: string;
  toolCallRecords: ToolCallRecord[];
  groundingOk: boolean;
  ungroundedTokens: string[];
  usage: { promptTokens: number; completionTokens: number };
  finishReason: string;
}

/**
 * `history` is the prior conversation as OpenAI chat messages (already trimmed
 * to the last-8-turns + rolling-summary + digest strategy — see chat/memory.ts;
 * this function does not do that eviction itself).
 */
export async function runAgentTurn(
  openai: OpenAI,
  systemPrompt: string,
  history: OpenAI.Chat.ChatCompletionMessageParam[],
  userMessage: string,
  scope: Scope,
  ctx: ToolContext,
  opts: AgentLoopOptions,
  signal?: AbortSignal,
  sink?: AgentStreamSink
): Promise<AgentTurnResult> {
  const { specs, allowedNames } = buildToolset(scope);

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userMessage },
  ];

  const toolCallRecords: ToolCallRecord[] = [];
  const toolResultsThisTurn: unknown[] = [];
  let promptTokens = 0;
  let completionTokens = 0;
  let finishReason = "stop";
  let groundingRetried = false;

  for (let round = 0; round < opts.maxRounds; round++) {
    const message = sink
      ? await runOneStreamedRound(openai, opts, messages, specs, signal, sink, (u) => {
          promptTokens += u.promptTokens;
          completionTokens += u.completionTokens;
        })
      : await runOneNonStreamedRound(openai, opts, messages, specs, signal, (u) => {
          promptTokens += u.promptTokens;
          completionTokens += u.completionTokens;
        });

    finishReason = message.finishReason;
    messages.push(message.assistantMessage);

    const toolCalls = message.assistantMessage.tool_calls ?? [];
    if (toolCalls.length === 0) {
      // Model produced a final answer — check grounding before returning.
      const answerText = coerceMessageContentToText(message.assistantMessage.content);
      const grounding = checkGrounding(answerText, toolResultsThisTurn, `${userMessage} ${todayIst()}`);
      if (!grounding.ok) {
        sink?.onReset?.();
        if (!groundingRetried) {
          // One corrective retry: tell the model exactly which tokens had no source.
          groundingRetried = true;
          messages.push({
            role: "user",
            content:
              `Your previous answer contained values not present in any tool result this turn: ` +
              `${grounding.ungroundedTokens.slice(0, 10).join(", ")}. Call the needed tools, or answer ` +
              `using only values you have retrieved. Do not mention this correction.`,
          });
          continue;
        }
        sink?.onToken(UNGROUNDED_FALLBACK);
        return {
          answerText: UNGROUNDED_FALLBACK,
          toolCallRecords,
          groundingOk: false,
          ungroundedTokens: grounding.ungroundedTokens,
          usage: { promptTokens, completionTokens },
          finishReason: "grounding_failed",
        };
      }
      return {
        answerText,
        toolCallRecords,
        groundingOk: grounding.ok,
        ungroundedTokens: grounding.ungroundedTokens,
        usage: { promptTokens, completionTokens },
        finishReason,
      };
    }

    // Independent tool calls run concurrently (they are read-only); results are then
    // recorded in the model's requested order so the audit trail and rs_N ids stay stable.
    const functionCalls = toolCalls.filter((c) => c.type === "function");
    const executed = await Promise.all(
      functionCalls.map(async (call) => {
        let args: unknown;
        try {
          args = JSON.parse(call.function.arguments);
        } catch {
          args = {};
        }
        sink?.onToolCallStart(call.function.name, args);
        const result = await executeTool(call.function.name, args, ctx, allowedNames);
        sink?.onToolCallEnd(call.function.name, result.record.rowCount, result.record.durationMs);
        return { call, result };
      })
    );

    for (const { call, result } of executed) {
      toolCallRecords.push(result.record);
      const payload = result.ok ? result.data : { error: result.error };
      toolResultsThisTurn.push(payload);
      const rsKey = `rs_${toolCallRecords.length}`;
      ctx.resultSets.set(rsKey, payload);
      ctx.resultSetSources?.set(rsKey, call.function.name);

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: wrapToolResultForModel(call.function.name, payload),
      });
    }
  }

  // Round cap hit without a final answer — degrade gracefully rather than hang.
  return {
    answerText:
      "I gathered some information but couldn't finish putting together a complete answer within " +
      "the allowed steps. Could you narrow your question?",
    toolCallRecords,
    groundingOk: true,
    ungroundedTokens: [],
    usage: { promptTokens, completionTokens },
    finishReason: "max_rounds",
  };
}

/**
 * The Chat Completions message `content` field is typed as
 * `string | ContentPart[] | null` to support multimodal input, but this
 * service only ever sends plain text and only ever expects plain text back
 * (no image/audio content parts in any tool or prompt here) — so a plain
 * string is the only shape that should ever actually appear at runtime.
 * This coercion exists purely to satisfy that broader SDK type.
 */
function coerceMessageContentToText(
  content: string | OpenAI.Chat.ChatCompletionAssistantMessageParam["content"] | null | undefined
): string {
  if (content == null) return "";
  if (typeof content === "string") return content;
  return content
    .map((part) => ("text" in part ? part.text : ""))
    .join("");
}

interface RoundResult {
  assistantMessage: OpenAI.Chat.ChatCompletionAssistantMessageParam & {
    tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
  };
  finishReason: string;
}

async function runOneNonStreamedRound(
  openai: OpenAI,
  opts: AgentLoopOptions,
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
  specs: ReturnType<typeof buildToolset>["specs"],
  signal: AbortSignal | undefined,
  onUsage: (u: { promptTokens: number; completionTokens: number }) => void
): Promise<RoundResult> {
  const response = await openai.chat.completions.create(
    {
      model: opts.model,
      messages,
      tools: specs.length > 0 ? specs : undefined,
      max_completion_tokens: opts.maxCompletionTokens,
    },
    { signal }
  );

  if (response.usage) {
    onUsage({
      promptTokens: response.usage.prompt_tokens ?? 0,
      completionTokens: response.usage.completion_tokens ?? 0,
    });
  }

  const choice = response.choices[0];
  const message = choice?.message ?? { role: "assistant", content: "" };
  return { assistantMessage: message, finishReason: choice?.finish_reason ?? "stop" };
}

/**
 * Streams one round via the SDK's chunk iterator, forwarding content deltas
 * to sink.onToken as they arrive, and reassembling the full message
 * (including tool_calls, which arrive as incremental argument-string deltas)
 * for the loop above to act on exactly like the non-streaming path.
 * `stream_options.include_usage` requests a final usage chunk — without it,
 * a streamed response reports no token counts at all.
 */
async function runOneStreamedRound(
  openai: OpenAI,
  opts: AgentLoopOptions,
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
  specs: ReturnType<typeof buildToolset>["specs"],
  signal: AbortSignal | undefined,
  sink: AgentStreamSink,
  onUsage: (u: { promptTokens: number; completionTokens: number }) => void
): Promise<RoundResult> {
  const stream = await openai.chat.completions.create(
    {
      model: opts.model,
      messages,
      tools: specs.length > 0 ? specs : undefined,
      max_completion_tokens: opts.maxCompletionTokens,
      stream: true,
      stream_options: { include_usage: true },
    },
    { signal }
  );

  let content = "";
  let finishReason = "stop";
  const toolCallsById = new Map<number, { id: string; name: string; arguments: string }>();

  for await (const chunk of stream) {
    const choice = chunk.choices[0];
    if (choice?.finish_reason) finishReason = choice.finish_reason;

    const delta = choice?.delta;
    if (delta?.content) {
      content += delta.content;
      sink.onToken(delta.content);
    }

    for (const tc of delta?.tool_calls ?? []) {
      const existing = toolCallsById.get(tc.index) ?? { id: tc.id ?? "", name: "", arguments: "" };
      if (tc.id) existing.id = tc.id;
      if (tc.function?.name) existing.name = tc.function.name;
      if (tc.function?.arguments) existing.arguments += tc.function.arguments;
      toolCallsById.set(tc.index, existing);
    }

    if (chunk.usage) {
      onUsage({
        promptTokens: chunk.usage.prompt_tokens ?? 0,
        completionTokens: chunk.usage.completion_tokens ?? 0,
      });
    }
  }

  const toolCalls =
    toolCallsById.size > 0
      ? [...toolCallsById.values()].map((tc) => ({
          id: tc.id,
          type: "function" as const,
          function: { name: tc.name, arguments: tc.arguments },
        }))
      : undefined;

  return {
    assistantMessage: { role: "assistant", content: content || null, tool_calls: toolCalls },
    finishReason,
  };
}
