import { useEffect, useRef } from "react";
import type { ChatMessage } from "../state/store.js";
import type { ReportArtifactMeta } from "../api/types.js";
import { Bubble } from "./Bubble.js";

export interface MessageListProps {
  messages: ChatMessage[];
  onCopy: (text: string) => void;
  onRetry: (messageId: string) => void;
  onDownloadArtifact: (artifact: ReportArtifactMeta, save?: boolean) => Promise<void>;
}

export function MessageList({ messages, onCopy, onRetry, onDownloadArtifact }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const wasAtBottomRef = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Only auto-scroll if the user was already at (or near) the bottom —
    // don't yank them back down if they scrolled up to read history.
    if (wasAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  return (
    <div
      ref={scrollRef}
      className="message-list custom-scrollbar"
      onScroll={(e) => {
        const el = e.currentTarget;
        wasAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {messages.map((m) => (
        <Bubble key={m.id} message={m} onCopy={onCopy} onRetry={() => onRetry(m.id)} onDownloadArtifact={onDownloadArtifact} />
      ))}
    </div>
  );
}
