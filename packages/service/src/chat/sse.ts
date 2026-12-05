/**
 * SSE frame encoding helpers (CLAUDE.md §8 event protocol):
 *   meta → tool_call → tool_result → token* → citation/artifact → done
 *   plus error and a :ping heartbeat every 15s.
 *
 * The browser's native EventSource can't send a POST or an Authorization
 * header, so the widget's contract is fetch() + ReadableStream + manual SSE
 * frame parsing — this module only writes frames, it doesn't care how the
 * far end reads them.
 */

export type SseEventName = "meta" | "tool_call" | "tool_result" | "token" | "reset" | "citation" | "artifact" | "done" | "error";

export function encodeSseEvent(event: SseEventName, data: unknown): string {
  const payload = typeof data === "string" ? data : JSON.stringify(data);
  return `event: ${event}\ndata: ${payload}\n\n`;
}

export function encodeSseHeartbeat(): string {
  return `:ping\n\n`;
}

/**
 * Response headers required for SSE to actually stream rather than buffer.
 * `X-Accel-Buffering: no` is the single most common way this ships broken —
 * nginx will buffer the whole response without it (CLAUDE.md §8).
 */
export const SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};
