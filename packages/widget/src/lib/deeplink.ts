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
 * Kept in English deliberately. These are discoverability affordances shown
 * BEFORE the user has typed anything, so they must not presume which of
 * en/hi/hinglish this user speaks — the assistant mirrors whatever language the
 * user actually writes in (see lang/detect.ts + the Language section of
 * llm/prompts/system.md), and a Hinglish chip on first open read as the widget
 * deciding that for them. Users who type Hinglish still get Hinglish answers.
 */
const SUGGESTED_PROMPTS: Record<string, string[]> = {
  purchase: [
    "Where are my pending indents stuck?",
    "POs pending lab testing",
    "Advance payments due this week",
    "Lab failures last 30 days",
  ],
  store: [
    "Indents awaiting technical approval",
    "Pending POs to be created",
    "Bills not received > 15 days",
  ],
  order: ["Orders pending logistics approval", "Pending PI payments", "Retention amounts due"],
  production: ["Job cards pending completion", "Recent QC failures"],
  payment: ["Payments pending approval", "Payments stuck at channel funding"],
  services: ["Service jobs pending payment", "Utility bills due this month"],
  repair: ["Repair tasks pending", "Machines sent to vendor, not yet returned"],
  inventory: ["Items below optimum stock", "Raw material stock for Purab"],
  dashboard: ["This month's purchase value by firm", "Top 5 bottlenecks across systems"],
};

const DEFAULT_PROMPTS = [
  "What's pending in my queue today?",
  "How much is pending overall?",
  "Summarize this week's activity",
  "What can I see with my access?",
];

export function suggestedPromptsFor(pathname: string): string[] {
  const system = pathname.replace(/^\//, "").split("/")[0] || "";
  return SUGGESTED_PROMPTS[system] ?? DEFAULT_PROMPTS;
}
