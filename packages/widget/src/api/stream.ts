/**
 * SSE-over-fetch reader. Native EventSource cannot send a POST body or an
 * Authorization header (CLAUDE.md §A6.1), so the widget's only option is
 * fetch() + ReadableStream + manual SSE frame parsing — this is that parser.
 */
import { authHeaders } from "../state/hostBridge.js";
import type { SseEvent } from "./types.js";

export interface StreamChatOptions {
  apiBase: string;
  message: string;
  conversationId?: string;
  signal?: AbortSignal;
}

/**
 * Parses `event: X\ndata: Y\n\n` frames (plus bare `:ping` heartbeats, which
 * are silently skipped) out of a raw SSE byte stream, yielding one parsed
 * SseEvent per frame as it completes.
 */
/** The service rejected the login token (expired, revoked or invalid): show "sign in again", not a network error. */
export class ChatAuthError extends Error {
  constructor() {
    super("Not authorized");
    this.name = "ChatAuthError";
  }
}

export async function* streamChat(opts: StreamChatOptions): AsyncGenerator<SseEvent> {
  const res = await fetch(`${opts.apiBase}/chat/stream`, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: opts.message, conversationId: opts.conversationId }),
    signal: opts.signal,
  });

  if (res.status === 401) throw new ChatAuthError();
  if (!res.ok || !res.body) {
    throw new Error(`Chat stream request failed: HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by a blank line (\n\n).
      let sepIndex: number;
      while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
        const rawFrame = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        const parsed = parseFrame(rawFrame);
        if (parsed) yield parsed;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseFrame(rawFrame: string): SseEvent | null {
  let eventName: string | null = null;
  let dataLine: string | null = null;

  for (const line of rawFrame.split("\n")) {
    if (line.startsWith(":")) continue; // heartbeat/comment
    if (line.startsWith("event:")) eventName = line.slice("event:".length).trim();
    else if (line.startsWith("data:")) dataLine = line.slice("data:".length).trim();
  }

  if (!eventName || dataLine == null) return null;

  try {
    const data = JSON.parse(dataLine);
    return { event: eventName, data } as SseEvent;
  } catch {
    return null;
  }
}
