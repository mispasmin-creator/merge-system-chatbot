import { suggestedPromptsFor } from "../lib/deeplink.js";

export interface EmptyStateProps {
  pathname: string;
  onPick: (prompt: string) => void;
}

/** Static map, no LLM call to generate prompts (CLAUDE.md §A3.8) — that's latency and cost for nothing. */
export function EmptyState({ pathname, onPick }: EmptyStateProps) {
  const prompts = suggestedPromptsFor(pathname);
  return (
    <div className="empty-state">
      <div className="empty-state-greeting">Kuch bhi poochho — indents, POs, payments, ya kuch bhi ERP se related.</div>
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
