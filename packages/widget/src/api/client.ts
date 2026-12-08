import type { ChatResponse, ReportArtifactMeta } from "./types.js";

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

export function resolveArtifactUrl(apiBase: string, downloadUrl: string): string {
  if (/^https?:\/\//i.test(downloadUrl)) return downloadUrl;
  const cleanBase = apiBase.replace(/\/+$/, "");
  const cleanPath = downloadUrl.startsWith("/") ? downloadUrl : `/${downloadUrl}`;
  if (cleanPath.startsWith("/v1/") && cleanBase.endsWith("/v1")) {
    return `${cleanBase.slice(0, -3)}${cleanPath}`;
  }
  return `${cleanBase}${cleanPath}`;
}

export async function downloadReportArtifact(
  apiBase: string,
  token: string,
  artifact: ReportArtifactMeta,
  /** Force a file save even for PDFs (which otherwise open in a new tab). */
  save = false
): Promise<void> {
  const url = resolveArtifactUrl(apiBase, artifact.downloadUrl);
  const res = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401) throw new ChatApiAuthError();

  if (!res.ok) {
    let msg = `Download failed (HTTP ${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) msg = errBody.error;
    } catch {
      /* ignore non-JSON error body */
    }
    throw new ChatApiError(msg, res.status);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  if (artifact.format === "pdf" && !save) {
    const win = window.open(objectUrl, "_blank", "noopener,noreferrer");
    if (!win) {
      // Fallback if popup blocker prevents opening a tab
      triggerBrowserDownload(objectUrl, artifact.filename);
    }
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return;
  }

  triggerBrowserDownload(objectUrl, artifact.filename);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

function triggerBrowserDownload(objectUrl: string, filename: string): void {
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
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
