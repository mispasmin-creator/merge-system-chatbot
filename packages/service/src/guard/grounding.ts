/**
 * Guard layer 6 (CLAUDE.md): every ID, firm name, and number in the final
 * answer must appear in a tool result from THIS turn. This catches both
 * hallucination (the model inventing a plausible-sounding figure) and
 * injection-driven exfiltration (a prompt-injected instruction telling the
 * model to state something not actually in any tool result) with one check —
 * it doesn't need to know WHY an unsupported claim appeared, only that it did.
 *
 * This is necessarily a heuristic, not a proof: it can't verify prose claims
 * ("the situation looks concerning"), only concrete tokens (numbers, IDs, firm
 * names). That's a deliberate scope — CLAUDE.md's guardrail table marks this
 * layer as one of the ones that "survives a total prompt-injection compromise"
 * for FABRICATED CONTENT specifically, not as a complete truthfulness checker.
 */
import { ALL_FIRMS_CANONICAL } from "../scope/firmAliases.js";

export interface GroundingResult {
  ok: boolean;
  ungroundedTokens: string[];
}

// Business IDs: RI-001, LIFT-0042, AP-01, etc. Bare numbers with 2+ digits.
// Bare 1-digit numbers are excluded — "Stage 1" or "step 3" are structural
// prose, not data claims, and flagging them produces unusable false-positive
// rates without adding any real safety margin.
const ID_PATTERN = /\b[A-Z]{1,5}-\d+\b/g;
const NUMBER_PATTERN = /\b\d{2,}(?:[.,]\d+)?\b/g;

function extractCandidateTokens(text: string): string[] {
  const tokens = new Set<string>();
  for (const m of text.matchAll(ID_PATTERN)) tokens.add(m[0]);
  for (const m of text.matchAll(NUMBER_PATTERN)) tokens.add(m[0]);
  for (const firm of ALL_FIRMS_CANONICAL) {
    if (text.includes(firm)) tokens.add(firm);
  }
  return [...tokens];
}

function flattenToolResultText(toolResults: unknown[]): string {
  return toolResults.map((r) => JSON.stringify(r)).join(" ");
}

/**
 * `toolResults` should be every tool result returned during THIS turn (not
 * prior turns — CLAUDE.md's memory strategy evicts old tool results to
 * digests specifically so grounding stays cheap and turn-scoped).
 */
export function checkGrounding(answerText: string, toolResults: unknown[]): GroundingResult {
  if (toolResults.length === 0) {
    // No tools were called this turn — nothing to ground against. Only an issue if the
    // answer contains data-shaped claims, which the caller (agentLoop.ts) decides how
    // to handle (e.g. permit for a pure greeting/refusal turn).
    const candidates = extractCandidateTokens(answerText);
    return candidates.length === 0 ? { ok: true, ungroundedTokens: [] } : { ok: false, ungroundedTokens: candidates };
  }

  const haystack = flattenToolResultText(toolResults);
  const candidates = extractCandidateTokens(answerText);
  const ungrounded = candidates.filter((tok) => !haystack.includes(tok));

  return { ok: ungrounded.length === 0, ungroundedTokens: ungrounded };
}
