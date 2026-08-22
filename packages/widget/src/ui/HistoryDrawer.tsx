import { CloseIcon } from "./icons.js";

export interface HistoryDrawerProps {
  onClose: () => void;
}

/**
 * The service doesn't yet expose a conversation-list endpoint (see
 * api/client.ts's fetchConversations, currently a stub returning []) — this
 * renders an honest "not available yet" state rather than a broken list, so
 * the affordance exists in the UI without lying about what it can do.
 */
export function HistoryDrawer({ onClose }: HistoryDrawerProps) {
  return (
    <div className="history-drawer">
      <div className="panel-header">
        <strong style={{ fontSize: 13 }}>History</strong>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close history">
          <CloseIcon />
        </button>
      </div>
      <div style={{ padding: 16, fontSize: 12, color: "var(--c-muted-foreground)" }}>
        Conversation history isn't available yet — check back soon.
      </div>
    </div>
  );
}
