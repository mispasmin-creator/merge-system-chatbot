/**
 * Conversation persistence shared by both /v1/chat (non-streaming) and
 * /v1/chat/stream (SSE) — factored out so the two routes don't duplicate the
 * conversation-lookup/history-load/message-persist logic. Both call
 * loadOrCreateConversation() then persistTurn() around their own call to
 * runAgentTurn().
 *
 * Context strategy (CLAUDE.md §9): "last 8 turns verbatim ... raw tool
 * results older than 2 turns replaced by digests." This module implements
 * the verbatim window; digest eviction of stored tool-call rows is a Phase 4
 * follow-up once report generation needs the scratch store to stay small —
 * today's tool results already don't re-enter history (only role:user/
 * assistant messages do), so the digest step has no effect yet and is safe
 * to defer.
 */
import type { PrismaClient as ChatClient } from "../../generated/chat-client/index.js";
import type OpenAI from "openai";
import type { Language } from "../lang/detect.js";
import type { ToolCallRecord } from "../tools/execute.js";

export const HISTORY_WINDOW_MESSAGES = 16; // last 8 user+assistant pairs, verbatim

/** Stored in place of a message the classifier blocked as an injection attempt (raw text goes to audit_events only). */
export const BLOCKED_MESSAGE_PLACEHOLDER = "[Message withheld: blocked by the safety check]";

export class ConversationNotFoundError extends Error {
  constructor() {
    super("Conversation not found or does not belong to the caller.");
    this.name = "ConversationNotFoundError";
  }
}

export async function loadOrCreateConversation(
  chat: ChatClient,
  loginId: number,
  conversationId: string | undefined
) {
  const conversation = conversationId
    ? await chat.conversation.findUnique({ where: { id: conversationId } })
    : await chat.conversation.create({ data: { loginId, languagePref: "auto" } });

  if (!conversation || conversation.loginId !== loginId) {
    throw new ConversationNotFoundError();
  }
  return conversation;
}

export async function loadHistory(
  chat: ChatClient,
  conversationId: string
): Promise<OpenAI.Chat.ChatCompletionMessageParam[]> {
  // Newest N, then back into chronological order. (Ordering ascending with `take` returned the
  // OLDEST N, so in a long conversation the model saw its first messages and none of the recent ones.)
  const newestFirst = await chat.message.findMany({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    take: HISTORY_WINDOW_MESSAGES,
  });
  const priorMessages = newestFirst.reverse();
  return priorMessages.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));
}

export async function persistUserMessage(
  chat: ChatClient,
  conversationId: string,
  content: string,
  language: Language
) {
  return chat.message.create({
    data: { conversationId, role: "user", content, language },
  });
}

export interface PersistAssistantTurnInput {
  conversationId: string;
  answerText: string;
  language: Language;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  finishReason: string;
  toolCallRecords: ToolCallRecord[];
  groundingOk: boolean;
  ungroundedTokens: string[];
  loginId: number;
}

export async function persistAssistantTurn(chat: ChatClient, input: PersistAssistantTurnInput) {
  const assistantMessage = await chat.message.create({
    data: {
      conversationId: input.conversationId,
      role: "assistant",
      content: input.answerText,
      language: input.language,
      model: input.model,
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      latencyMs: input.latencyMs,
      finishReason: input.finishReason,
    },
  });

  if (input.toolCallRecords.length > 0) {
    await chat.toolCall.createMany({
      data: input.toolCallRecords.map((r) => ({
        messageId: assistantMessage.id,
        name: r.name,
        argsJson: JSON.stringify(r.argsRedacted),
        rowCount: r.rowCount,
        truncated: r.truncated,
        durationMs: Math.round(r.durationMs),
        firmPredicateJson: r.firmPredicateApplied ? JSON.stringify(r.firmPredicateApplied) : null,
        errorCode: r.errorCode,
      })),
    });
  }

  // languagePref records the last DETECTED language, so it's fine to overwrite
  // each turn — it only ever acts as the sticky fallback for an ambiguous
  // message. An explicit user request lives in languagePin and is deliberately
  // NOT touched here, or a single detection blip would silently unpin it.
  await chat.conversation.update({
    where: { id: input.conversationId },
    data: { lastMessageAt: new Date(), languagePref: input.language },
  });

  if (!input.groundingOk) {
    await chat.auditEvent.create({
      data: {
        loginId: input.loginId,
        conversationId: input.conversationId,
        kind: "grounding_failure",
        detailJson: JSON.stringify({ ungroundedTokens: input.ungroundedTokens }),
      },
    });
  }

  return assistantMessage;
}
