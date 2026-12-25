import { useState, type CSSProperties } from "react";
import type { WidgetState } from "../state/store.js";
import type { HostUser } from "../state/hostBridge.js";
import type { ReportArtifactMeta } from "../api/types.js";
import { MessageList } from "./MessageList.js";
import { EmptyState } from "./EmptyState.js";
import { Composer } from "./Composer.js";
import { HistoryDrawer } from "./HistoryDrawer.js";
import { Notice } from "./Notice.js";
import { NewChatIcon, HistoryIcon, ExpandIcon, CollapseIcon, CloseIcon, PassaryMarkIcon } from "./icons.js";

export interface PanelProps {
  state: WidgetState;
  user: HostUser | null;
  pathname: string;
  previewMode: boolean;
  /** Set only once the button has been dragged somewhere else. */
  style?: CSSProperties;
  onClose: () => void;
  onToggleWide: () => void;
  onNewChat: () => void;
  onComposerChange: (v: string) => void;
  onSend: (text?: string) => void;
  onStop: () => void;
  onRetry: (messageId: string) => void;
  onDownloadArtifact: (artifact: ReportArtifactMeta, save?: boolean) => Promise<void>;
}

function firmScopeLabel(user: HostUser | null): string {
  if (!user) return "";
  if (!user.firm_name || user.firm_name.toLowerCase() === "all") return "All firms";
  return user.firm_name;
}

export function Panel(props: PanelProps) {
  const { state, user, pathname, previewMode, onClose, onToggleWide, onNewChat, onComposerChange, onSend, onStop, onRetry, onDownloadArtifact } = props;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [noticeText, setNoticeText] = useState<string | null>(null);

  const showNotice = (text: string) => {
    setNoticeText(text);
    setTimeout(() => setNoticeText(null), 2000);
  };

  return (
    <div className="panel" data-wide={state.wide} style={props.style} role="dialog" aria-label="Passary Assistant">
      {historyOpen ? (
        <HistoryDrawer onClose={() => setHistoryOpen(false)} />
      ) : (
        <>
          <div className="panel-header">
            <div className="panel-header-title">
              <span className="panel-header-mark" aria-hidden>
                <PassaryMarkIcon />
              </span>
              <div className="panel-header-text">
                <strong>Passary Assistant</strong>
                <span>{firmScopeLabel(user)}</span>
              </div>
            </div>
            <div className="panel-header-actions">
              <button type="button" className="icon-btn" aria-label="New chat" onClick={onNewChat}>
                <NewChatIcon />
              </button>
              <button type="button" className="icon-btn" aria-label="History" onClick={() => setHistoryOpen(true)}>
                <HistoryIcon />
              </button>
              <button type="button" className="icon-btn" aria-label={state.wide ? "Compact view" : "Wide view"} onClick={onToggleWide}>
                {state.wide ? <CollapseIcon /> : <ExpandIcon />}
              </button>
              <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
                <CloseIcon />
              </button>
            </div>
          </div>

          {previewMode ? <div className="preview-notice">Preview only — sign in through the host app to send messages.</div> : null}

          {state.messages.length === 0 ? (
            <EmptyState pathname={pathname} disabled={previewMode} onPick={(prompt) => onSend(prompt)} />
          ) : (
            <MessageList
              messages={state.messages}
              onCopy={(text) => {
                navigator.clipboard?.writeText(text).then(() => showNotice("Copied"));
              }}
              onRetry={onRetry}
              onDownloadArtifact={onDownloadArtifact}
            />
          )}

          <Composer
            value={state.composerValue}
            onChange={onComposerChange}
            onSend={() => onSend()}
            onStop={onStop}
            isStreaming={state.isStreaming}
            disabled={state.isStreaming || state.authError || previewMode}
          />
        </>
      )}
      <Notice text={noticeText} />
    </div>
  );
}
