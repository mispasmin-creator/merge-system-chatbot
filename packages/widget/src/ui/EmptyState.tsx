import { suggestedPromptsFor } from "../lib/deeplink.js";

export interface EmptyStateProps {
  pathname: string;
  onPick: (prompt: string) => void;
}

/**
 * Static map, no LLM call to generate prompts (CLAUDE.md §A3.8) — that's latency
 * and cost for nothing.
 *
 * The greeting is intentionally English and neutral. It used to open with
 * "Kuch bhi poochho — …", which presumed the user speaks Hinglish before they'd
 * typed a single character. Language is now mirrored from the user's own input
 * (lang/detect.ts) rather than announced by the UI up front.
 */
export function EmptyState({ pathname, onPick }: EmptyStateProps) {
  const prompts = suggestedPromptsFor(pathname);
  return (
    <div className="empty-state">
      <div className="empty-state-greeting">Ask about indents, POs, payments — anything in the ERP you have access to.</div>
      <div className="prompt-chips">
        {prompts.map((p) => (
          <button key={p} type="button" className="prompt-chip" onClick={() => onPick(p)}>
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
