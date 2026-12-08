import { lazy, Suspense } from "react";
import type { ChatMessage } from "../state/store.js";
import type { ReportArtifactMeta } from "../api/types.js";
import { ToolTrace } from "./ToolTrace.js";
import { ReportCard } from "./ReportCard.js";
import { CopyIcon } from "./icons.js";

const Markdown = lazy(() => import("./Markdown.js"));

export interface BubbleProps {
  message: ChatMessage;
  onCopy: (text: string) => void;
  onRetry: () => void;
  onDownloadArtifact: (artifact: ReportArtifactMeta, save?: boolean) => Promise<void>;
}

export function Bubble({ message, onCopy, onRetry, onDownloadArtifact }: BubbleProps) {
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
        {message.artifacts.length > 0 ? (
          <div className="report-cards">
            {message.artifacts.map((artifact) => (
              <ReportCard key={artifact.artifactId} artifact={artifact} onDownload={onDownloadArtifact} />
            ))}
          </div>
        ) : null}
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
