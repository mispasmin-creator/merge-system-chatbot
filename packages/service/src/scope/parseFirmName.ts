import { ALL_FIRMS_CANONICAL, isCanonicalFirm, type CanonicalFirm } from "./firmAliases.js";

/**
 * Parses `login.firm_name`, which the vendored parseUserPermissions() NEVER reads
 * (see systemRegistry.js — it only looks at page_access). This is OUR responsibility.
 *
 * Observed shapes (docs/payment-migration-notes.md §5, docs/repair-migration-notes.md §6):
 *   - the literal string "all"
 *   - a JSON-stringified array, e.g. '["Pmmpl","Purab"]'
 *   - a comma-separated string, e.g. "PMMPL, RKL, Purab"
 *   - a single bare firm name
 *
 * Returns the special sentinel `"all"` (never left as a wildcard downstream —
 * resolveScope.ts expands it to the full canonical set before it reaches a query)
 * or an array of raw (not yet alias-resolved) firm strings.
 */
export type ParsedFirmName = "all" | string[];

export function parseFirmName(raw: string | null | undefined): ParsedFirmName {
  if (raw == null) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const lower = trimmed.toLowerCase();
  if (lower === "all") return "all";

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
      }
    } catch {
      // fall through to CSV parsing below — malformed JSON is treated as a bare/CSV string
    }
  }

  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Expands the `"all"` sentinel to the full canonical firm list; passes arrays through unchanged. */
export function expandFirmNameAll(parsed: ParsedFirmName): string[] {
  return parsed === "all" ? [...ALL_FIRMS_CANONICAL] : parsed;
}

export { ALL_FIRMS_CANONICAL, isCanonicalFirm };
export type { CanonicalFirm };
