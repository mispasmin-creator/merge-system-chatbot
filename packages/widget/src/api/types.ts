/**
 * Mirrors the service's SSE event protocol exactly (packages/service/src/chat/sse.ts
 * and app.ts's /v1/chat/stream handler). Kept as a hand-written mirror, not a
 * shared import, because the widget and service are separate deployable
 * artifacts with separate build pipelines — see CLAUDE.md's repo layout note.
 */

export interface SseMetaEvent {
  conversationId: string;
  language: "en" | "hi" | "hinglish";
  scopeHash: string;
  requestId: string;
}

export interface SseToolCallEvent {
  name: string;
  args: Record<string, string | number | boolean>;
}

export interface SseToolResultEvent {
  name: string;
  rowCount: number | null;
  tookMs: number;
}

export interface SseTokenEvent {
  t: string;
}

export interface SseDoneEvent {
  finishReason: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface SseErrorEvent {
  code: string;
  message: string;
}

export interface ReportArtifactMeta {
  artifactId: string;
  title: string;
  filename: string;
  format: "pdf" | "xlsx";
  mimeType: string;
  downloadUrl: string;
  rowCount: number;
  sizeBytes: number;
  expiresAt: string;
}

export type SseEvent =
  | { event: "meta"; data: SseMetaEvent }
  | { event: "tool_call"; data: SseToolCallEvent }
  | { event: "tool_result"; data: SseToolResultEvent }
  | { event: "token"; data: SseTokenEvent }
  | { event: "reset"; data: Record<string, never> }
  | { event: "artifact"; data: ReportArtifactMeta }
  | { event: "done"; data: SseDoneEvent }
  | { event: "error"; data: SseErrorEvent };

export interface ChatResponse {
  conversationId: string;
  answer: string;
  language: "en" | "hi" | "hinglish";
  toolCalls: Array<{ name: string; rowCount: number | null; durationMs: number }>;
  artifacts?: ReportArtifactMeta[];
  groundingOk: boolean;
  usage: { promptTokens: number; completionTokens: number };
}
