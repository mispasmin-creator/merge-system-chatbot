import { lazy, Suspense } from "react";
import type { ChatMessage } from "../state/store.js";
import { ToolTrace } from "./ToolTrace.js";
import { CopyIcon } from "./icons.js";

const Markdown = lazy(() => import("./Markdown.js"));

export interface BubbleProps {
  message: ChatMessage;
  onCopy: (text: string) => void;
  onRetry: () => void;
}

export function Bubble({ message, onCopy, onRetry }: BubbleProps) {
  if (message.role === "user") {
    return <div className="bubble-user">{message.text}</div>;
  }

  return (
    <div>
      <ToolTrace entries={message.toolTrace} />
      <div className="bubble-assistant">
        {message.text ? (
          <Suspense fallback={<span>{message.text}</span>}>
            <Markdown text={message.text} />
          </Suspense>
        ) : null}
        {message.streaming ? <span className="stream-cursor" /> : null}
        {message.error ? (
          <div style={{ marginTop: 4 }}>
            <span style={{ color: "var(--c-destructive)", fontSize: 12 }}>
              {message.text ? "Response interrupted." : "Can't reach the assistant."}
            </span>
            <button type="button" className="retry-btn" onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : null}
      </div>
      {!message.streaming && message.text ? (
        <button
          type="button"
          className="icon-btn"
          style={{ width: 22, height: 22, marginTop: 2 }}
          aria-label="Copy"
          onClick={() => onCopy(message.text)}
        >
          <CopyIcon />
        </button>
      ) : null}
    </div>
  );
}
