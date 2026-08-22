import type { ChatResponse } from "./types.js";

export class ChatApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "ChatApiError";
  }
}

export class ChatApiAuthError extends ChatApiError {
  constructor() {
    super("Session expired", 401);
    this.name = "ChatApiAuthError";
  }
}

export async function sendChatMessage(apiBase: string, token: string, message: string, conversationId?: string): Promise<ChatResponse> {
  const res = await fetch(`${apiBase}/chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message, conversationId }),
  });

  if (res.status === 401) throw new ChatApiAuthError();
  if (res.status === 429) throw new ChatApiError("Too many requests", 429);
  if (!res.ok) throw new ChatApiError(`Chat request failed: HTTP ${res.status}`, res.status);

  return res.json();
}

/**
 * NOT YET IMPLEMENTED SERVER-SIDE. The service currently exposes only
 * /v1/chat, /v1/chat/stream, and /v1/me/scope (see packages/service/src/app.ts) —
 * there is no conversation-listing or feedback endpoint yet, so History and
 * thumbs-feedback are UI affordances that degrade gracefully (disabled /
 * no-op) rather than calling routes that don't exist. Wire these up for real
 * once the corresponding routes ship.
 */
export interface ConversationSummary {
  id: string;
  title: string | null;
  lastMessageAt: string;
}

export async function fetchConversations(_apiBase: string, _token: string): Promise<ConversationSummary[]> {
  return [];
}

export async function submitFeedback(_apiBase: string, _token: string, _messageId: string, _thumbsUp: boolean, _reason?: string): Promise<void> {
  // no-op until the service exposes a feedback endpoint
}
