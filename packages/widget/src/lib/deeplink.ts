/**
 * Validates a model-emitted deep-link reference against the mechanically
 * extracted allow-list before it becomes a navigation primitive (CLAUDE.md
 * §A3.9: "a hallucinated or ERP-field-injected link must not become a
 * navigation primitive"). This is the widget's OWN check — defense in
 * depth alongside the service's build_deeplink tool, which validates the
 * same thing server-side against the caller's actual grants.
 */
import { DEEPLINK_PATHS } from "./deeplinkPaths.generated.js";

const SYSTEM_ALLOWLIST = new Set(Object.keys(DEEPLINK_PATHS));

export interface DeepLinkRef {
  system: string;
  hashPath: string;
  label: string;
}

export function isValidDeepLink(system: string, hashPath: string): boolean {
  if (!SYSTEM_ALLOWLIST.has(system)) return false;
  const paths = DEEPLINK_PATHS[system];
  return paths != null && paths.includes(hashPath);
}

/**
 * Route-aware suggested prompts (CLAUDE.md §A3.8) — no LLM call, a static map.
 *
 * Deliberately MIXED English and Hinglish per route, rather than all of one.
 * Two failure modes to avoid, and the mix is what avoids both:
 *
 *   - All Hinglish (what shipped first) presumes the user speaks it before
 *     they've typed a character.
 *   - All English hides the fact that Hinglish works at all — most users would
 *     never discover it, which was the point of supporting it.
 *
 * Showing both makes the capability discoverable while presuming nothing; the
 * assistant then mirrors whatever language the user actually writes in (see
 * lang/detect.ts and the Language section of llm/prompts/system.md).
 *
 * Hinglish chips stay in Latin script — the register the app itself ships
 * ("Kahan Ruka Hai" is a production column header) and what users type.
 */
// Only the modules connected to the assistant (service: scope/enabledModules.ts):
// Purchase, Order, Production, Inventory, Lead. Pages of other modules get DEFAULT_PROMPTS.
const SUGGESTED_PROMPTS: Record<string, string[]> = {
  purchase: [
    "Kahan ruka hai — pending indents?",
    "Top 5 vendors by lifted quantity this year",
    "Purchase indents by firm",
  ],
  order: [
    "How many orders did we receive last month?",
    "Top 5 customers by order value this year",
    "Is mahine ka total PO value kitna hai?",
  ],
  production: ["Production orders by status", "Is mahine kitne production orders bane?"],
  inventory: ["Items below optimum stock", "Purab ka raw material stock kitna hai?"],
  dashboard: [
    "This month's order value by firm",
    "Summary of purchase, order and production this month",
    "Sabse zyada kahan ruka hua hai?",
  ],
};

const DEFAULT_PROMPTS = [
  "How many orders did we receive this month?",
  "Kitne purchase indents pending hain?",
  "Production orders by status",
  "Mujhe kya kya dikh sakta hai?",
];

export function suggestedPromptsFor(pathname: string): string[] {
  const system = pathname.replace(/^\//, "").split("/")[0] || "";
  return SUGGESTED_PROMPTS[system] ?? DEFAULT_PROMPTS;
}
