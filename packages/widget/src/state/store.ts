/**
 * Vanilla external store consumed via React's useSyncExternalStore — no
 * Redux, matching CLAUDE.md §"Repository layout"'s `state/store.ts` note.
 */
import type { SseEvent, ReportArtifactMeta } from "../api/types.js";

export type MessageRole = "user" | "assistant";

export interface ToolTraceEntry {
  name: string;
  status: "running" | "done";
  rowCount: number | null;
  tookMs: number | null;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  text: string;
  streaming: boolean;
  toolTrace: ToolTraceEntry[];
  artifacts: ReportArtifactMeta[];
  error?: string;
}

export interface WidgetState {
  open: boolean;
  wide: boolean;
  conversationId: string | null;
  messages: ChatMessage[];
  composerValue: string;
  isStreaming: boolean;
  hasUnread: boolean; // a response completed while the panel was closed
  authError: boolean;
}

type Listener = () => void;

function genId(): string {
  return `m_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

export function createStore() {
  let state: WidgetState = {
    open: false,
    wide: false,
    conversationId: null,
    messages: [],
    composerValue: "",
    isStreaming: false,
    hasUnread: false,
    authError: false,
  };

  const listeners = new Set<Listener>();

  function emit() {
    for (const l of listeners) l();
  }

  function getState(): WidgetState {
    return state;
  }

  function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function setOpen(open: boolean) {
    state = { ...state, open, hasUnread: open ? false : state.hasUnread };
    emit();
  }

  function setWide(wide: boolean) {
    state = { ...state, wide };
    emit();
  }

  function setComposerValue(value: string) {
    state = { ...state, composerValue: value };
    emit();
  }

  function addUserMessage(text: string): string {
    const id = genId();
    state = {
      ...state,
      messages: [...state.messages, { id, role: "user", text, streaming: false, toolTrace: [], artifacts: [] }],
      composerValue: "",
    };
    emit();
    return id;
  }

  function startAssistantMessage(): string {
    const id = genId();
    state = {
      ...state,
      isStreaming: true,
      messages: [...state.messages, { id, role: "assistant", text: "", streaming: true, toolTrace: [], artifacts: [] }],
    };
    emit();
    return id;
  }

  function appendToken(messageId: string, delta: string) {
    state = {
      ...state,
      messages: state.messages.map((m) => (m.id === messageId ? { ...m, text: m.text + delta } : m)),
    };
    emit();
  }

  function resetText(messageId: string) {
    state = {
      ...state,
      messages: state.messages.map((m) => (m.id === messageId ? { ...m, text: "" } : m)),
    };
    emit();
  }

  function addToolCallStart(messageId: string, name: string) {
    state = {
      ...state,
      messages: state.messages.map((m) =>
        m.id === messageId ? { ...m, toolTrace: [...m.toolTrace, { name, status: "running", rowCount: null, tookMs: null }] } : m
      ),
    };
    emit();
  }

  function addToolCallEnd(messageId: string, name: string, rowCount: number | null, tookMs: number) {
    state = {
      ...state,
      messages: state.messages.map((m) => {
        if (m.id !== messageId) return m;
        const trace = [...m.toolTrace];
        const idx = trace.findLastIndex((t) => t.name === name && t.status === "running");
        if (idx >= 0) trace[idx] = { name, status: "done", rowCount, tookMs };
        return { ...m, toolTrace: trace };
      }),
    };
    emit();
  }

  function finishAssistantMessage(messageId: string, conversationId: string | null, wasOpen: boolean) {
    state = {
      ...state,
      isStreaming: false,
      conversationId: conversationId ?? state.conversationId,
      hasUnread: !wasOpen,
      messages: state.messages.map((m) => (m.id === messageId ? { ...m, streaming: false } : m)),
    };
    emit();
  }

  function setMessageError(messageId: string, error: string) {
    state = {
      ...state,
      isStreaming: false,
      messages: state.messages.map((m) => (m.id === messageId ? { ...m, streaming: false, error } : m)),
    };
    emit();
  }

  function addArtifact(messageId: string, artifact: ReportArtifactMeta) {
    state = {
      ...state,
      messages: state.messages.map((m) => {
        if (m.id !== messageId) return m;
        if (m.artifacts.some((a) => a.artifactId === artifact.artifactId)) return m;
        return { ...m, artifacts: [...m.artifacts, artifact] };
      }),
    };
    emit();
  }

  function newConversation() {
    state = { ...state, conversationId: null, messages: [] };
    emit();
  }

  function setAuthError(authError: boolean) {
    state = { ...state, authError };
    emit();
  }

  return {
    getState,
    subscribe,
    setOpen,
    setWide,
    setComposerValue,
    addUserMessage,
    startAssistantMessage,
    appendToken,
    resetText,
    addToolCallStart,
    addToolCallEnd,
    finishAssistantMessage,
    setMessageError,
    addArtifact,
    newConversation,
    setAuthError,
  };
}

export type Store = ReturnType<typeof createStore>;

/** Applies one parsed SSE event to the store for a given in-flight assistant message id. */
export function applySseEvent(store: Store, messageId: string, wasOpenAtStart: boolean, event: SseEvent): void {
  switch (event.event) {
    case "meta":
      break; // conversationId captured on 'done' to keep this function pure per-event
    case "tool_call":
      store.addToolCallStart(messageId, event.data.name);
      break;
    case "tool_result":
      store.addToolCallEnd(messageId, event.data.name, event.data.rowCount, event.data.tookMs);
      break;
    case "token":
      store.appendToken(messageId, event.data.t);
      break;
    case "reset":
      store.resetText(messageId);
      break;
    case "artifact":
      store.addArtifact(messageId, event.data);
      break;
    case "done":
      store.finishAssistantMessage(messageId, null, wasOpenAtStart);
      break;
    case "error":
      store.setMessageError(messageId, event.data.message);
      break;
  }
}
