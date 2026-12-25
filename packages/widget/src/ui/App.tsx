import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { createStore, applySseEvent, type Store } from "../state/store.js";
import { streamChat, ChatAuthError } from "../api/stream.js";
import { downloadReportArtifact, ChatApiAuthError } from "../api/client.js";
import type { ReportArtifactMeta } from "../api/types.js";
import { hasSession, getStoredUser, watchSessionLoss, type HostUser } from "../state/hostBridge.js";
import { getWidePref, setWidePref } from "../state/persist.js";
import { Fab } from "./Fab.js";
import { Panel } from "./Panel.js";
import { useDraggableFab } from "./useDraggableFab.js";
import { panelStyle } from "../state/fabPosition.js";

export interface AppProps {
  apiBase: string;
  getPathname: () => string;
  previewMode: boolean;
  destroySignal: { current: boolean };
}

/**
 * Root component mounted into the shadow root by entry.ts. Owns the SSE
 * lifecycle, session-loss detection, and the open/closed FAB↔Panel toggle.
 * Checks the session fresh on every send (never a snapshot — see state/hostBridge.ts).
 */
export function App({ apiBase, getPathname, previewMode }: AppProps) {
  const storeRef = useRef<Store | null>(null);
  if (!storeRef.current) storeRef.current = createStore();
  const store = storeRef.current;

  const state = useSyncExternalStore(store.subscribe, store.getState);
  const abortRef = useRef<AbortController | null>(null);
  const userRef = useRef<HostUser | null>(getStoredUser());
  const drag = useDraggableFab();
  const panelPosition = panelStyle(drag.position, state.wide, drag.fabSize, drag.view);

  useEffect(() => {
    store.setWide(getWidePref());
    if (previewMode) return;
    const stop = watchSessionLoss(() => store.setAuthError(true));
    return stop;
  }, [previewMode, store]);

  const send = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? state.composerValue).trim();
      if (!text) return;

      if (!hasSession()) {
        if (!previewMode) store.setAuthError(true);
        return;
      }

      store.addUserMessage(text);
      const assistantId = store.startAssistantMessage();
      const wasOpenAtStart = state.open;

      const controller = new AbortController();
      abortRef.current = controller;
      let lastConversationId: string | null = null;

      try {
        for await (const event of streamChat({
          apiBase,
          message: text,
          conversationId: state.conversationId ?? undefined,
          signal: controller.signal,
        })) {
          if (event.event === "meta") {
            // applySseEvent is kept pure-per-event, so conversationId (which only
            // arrives on 'meta', not 'done') is captured here and applied below.
            lastConversationId = event.data.conversationId;
          }
          applySseEvent(store, assistantId, wasOpenAtStart, event);
        }
        store.finishAssistantMessage(assistantId, lastConversationId, wasOpenAtStart);
      } catch (err) {
        if (err instanceof ChatAuthError) {
          store.setMessageError(assistantId, "Session expired");
          store.setAuthError(true);
        } else if (controller.signal.aborted) {
          store.setMessageError(assistantId, "Response interrupted");
        } else {
          store.setMessageError(assistantId, err instanceof Error ? err.message : "Can't reach the assistant.");
        }
      } finally {
        abortRef.current = null;
      }
    },
    [apiBase, previewMode, state.composerValue, state.conversationId, state.open, store]
  );

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleRetry = useCallback(
    (_messageId: string) => {
      const lastUser = [...state.messages].reverse().find((m) => m.role === "user");
      if (lastUser) send(lastUser.text);
    },
    [state.messages, send]
  );

  const handleDownloadArtifact = useCallback(
    async (artifact: ReportArtifactMeta, save?: boolean) => {
      if (!hasSession()) {
        if (!previewMode) store.setAuthError(true);
        throw new Error("Session expired — sign in again to download this report.");
      }
      try {
        await downloadReportArtifact(apiBase, artifact, save);
      } catch (err) {
        if (err instanceof ChatApiAuthError) {
          store.setAuthError(true);
        }
        throw err;
      }
    },
    [apiBase, previewMode, store]
  );

  if (state.authError) {
    return (
      <>
        <Fab open={state.open} hasUnread={false} onToggle={() => store.setOpen(!state.open)} drag={drag} />
        {state.open ? (
          <div className="panel" style={panelPosition}>
            <div style={{ padding: 20, fontSize: 13, textAlign: "center" }}>Session expired — sign in again to continue.</div>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      {state.open ? (
        <Panel
          state={state}
          user={userRef.current}
          pathname={getPathname()}
          previewMode={previewMode}
          style={panelPosition}
          onClose={() => store.setOpen(false)}
          onToggleWide={() => {
            const next = !state.wide;
            store.setWide(next);
            setWidePref(next);
          }}
          onNewChat={() => store.newConversation()}
          onComposerChange={store.setComposerValue}
          onSend={send}
          onStop={handleStop}
          onRetry={handleRetry}
          onDownloadArtifact={handleDownloadArtifact}
        />
      ) : null}
      <Fab open={state.open} hasUnread={state.hasUnread} onToggle={() => store.setOpen(!state.open)} drag={drag} />
    </>
  );
}
