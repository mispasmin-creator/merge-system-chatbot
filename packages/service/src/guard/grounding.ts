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
// Comma-grouped numbers (Western 55,933,063 or Indian 5,59,33,063) are captured whole so they
// can be compared by value; otherwise a correctly formatted figure splits into fragments
// ("5,59") that never appear in the raw JSON and a true answer is wrongly rejected.
const NUMBER_PATTERN = /\b(?:\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d{2,}(?:\.\d+)?)\b/g;
const HAYSTACK_NUMBER = /-?\d+(?:\.\d+)?/g;

function extractCandidateTokens(text: string): string[] {
  const tokens = new Set<string>();
  for (const m of text.matchAll(ID_PATTERN)) tokens.add(m[0]);
  for (const m of text.matchAll(NUMBER_PATTERN)) tokens.add(m[0]);
  for (const firm of ALL_FIRMS_CANONICAL) {
    if (text.includes(firm)) tokens.add(firm);
  }
  return [...tokens];
}

/**
 * A number in the answer counts as grounded if, after removing grouping commas, it equals a
 * number in the tool results exactly or that number rounded to 0, 1 or 2 decimals. This only
 * accepts presentation changes of a figure the tools really returned, never new figures.
 */
function numberIsGrounded(token: string, haystackNumbers: number[]): boolean {
  const value = Number(token.replace(/,/g, ""));
  if (!Number.isFinite(value)) return false;
  return haystackNumbers.some(
    (h) =>
      h === value ||
      Math.round(h) === value ||
      Math.round(h * 10) / 10 === value ||
      Math.round(h * 100) / 100 === value,
  );
}

function flattenToolResultText(toolResults: unknown[]): string {
  return toolResults.map((r) => JSON.stringify(r)).join(" ");
}

/**
 * `toolResults` should be every tool result returned during THIS turn (not
 * prior turns — CLAUDE.md's memory strategy evicts old tool results to
 * digests specifically so grounding stays cheap and turn-scoped).
 *
 * `trustedText` is text that is not ERP data but may be repeated back safely: the user's own
 * message this turn and today's date. Echoing "RI-001" or "31 February" from the question is
 * not a fabricated claim; without this, refusals and "that date is invalid" replies fail.
 */
export function checkGrounding(answerText: string, toolResults: unknown[], trustedText = ""): GroundingResult {
  const candidates = extractCandidateTokens(answerText);
  if (candidates.length === 0) return { ok: true, ungroundedTokens: [] };

  const haystack = `${flattenToolResultText(toolResults)} ${trustedText}`;
  let haystackNumbers: number[] | null = null;
  const ungrounded = candidates.filter((tok) => {
    if (haystack.includes(tok)) return false;
    if (!/^[\d.,]+$/.test(tok)) return true;
    haystackNumbers ??= [...haystack.matchAll(HAYSTACK_NUMBER)].map((m) => Number(m[0]));
    return !numberIsGrounded(tok, haystackNumbers);
  });

  return { ok: ungrounded.length === 0, ungroundedTokens: ungrounded };
}
