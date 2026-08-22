import { useRef, useCallback } from "react";
import { SendIcon, StopIcon } from "./icons.js";

export interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  isStreaming: boolean;
  disabled: boolean;
}

const MAX_ROWS = 6;
const CHAR_WARN_THRESHOLD = 1500;

/**
 * IME/Devanagari handling is the critical detail (CLAUDE.md §A3.6): Google
 * Indic / Gboard transliteration keyboards fire `Enter` to COMMIT a
 * candidate, not to submit. `isComposing` alone is unreliable on some
 * Android IMEs, so a compositionstart/compositionend ref backs it up. Miss
 * this and the widget sends half-typed Hindi words — the single most likely
 * reported bug if this guard is wrong.
 */
export function Composer({ value, onChange, onSend, onStop, isStreaming, disabled }: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  const isTouchDevice = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;

  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const lineHeight = 20;
    const maxHeight = lineHeight * MAX_ROWS;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;
    if (e.nativeEvent.isComposing || composingRef.current) return; // IME candidate commit, not submit
    if (isTouchDevice) return; // mobile: Enter always inserts a newline, only the send button submits
    if (e.shiftKey) return; // explicit newline
    e.preventDefault();
    if (value.trim() && !disabled) onSend();
  };

  return (
    <div className="composer-area">
      <div className="composer-row">
        <textarea
          ref={textareaRef}
          className="composer-textarea"
          rows={1}
          value={value}
          placeholder="Kuch bhi poochho — indents, POs, payments…"
          enterKeyHint="send"
          autoCapitalize="sentences"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            onChange(e.target.value);
            autoGrow();
          }}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
          }}
        />
        {isStreaming ? (
          <button type="button" className="send-btn" onClick={onStop} aria-label="Stop">
            <StopIcon />
          </button>
        ) : (
          <button
            type="button"
            className="send-btn"
            onClick={onSend}
            disabled={disabled || !value.trim()}
            aria-label="Send"
          >
            <SendIcon />
          </button>
        )}
      </div>
      <div className="composer-hint">
        <span>Enter to send · Shift+Enter for a new line</span>
        {value.length > CHAR_WARN_THRESHOLD ? <span>{value.length}/4000</span> : null}
      </div>
    </div>
  );
}
