/**
 * Guard layer 4 (CLAUDE.md): a post-serialization scan for any firm value
 * outside the caller's alias set, and a defense-in-depth PII pattern check.
 * This runs on EVERY tool result, after applyFirmScope should already have
 * restricted the query — it exists to catch the case where a handler bug
 * (wrong relation path, forgotten scope call caught late, a JOIN that fans
 * out unexpectedly) let something through anyway.
 *
 * A hit here is NOT a normal error — it's the `scope_violation` audit event
 * CLAUDE.md says must be "flat zero" in /metrics, alerted on any increment.
 */
import type { Scope } from "../scope/resolveScope.js";
import { buildAliasIndex, resolveFirmAlias } from "../scope/firmAliases.js";

export interface ScanResult {
  ok: boolean;
  reason?: string;
}

const PASSWORD_LIKE_KEYS = /^(password|passwordHash|pwd|secret|token|apiKey|api_key)$/i;
// 6+ consecutive digits catches PANs (10 chars, mixed) less reliably than a dedicated PAN
// regex would, but the real defense against PII is column projection in base.repo.ts
// (password is never SELECTed at all) — this is a coarse backstop, not the primary control.
const LONG_DIGIT_RUN = /\b\d{9,}\b/;

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 6 || value == null) return;
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectStrings(v, out, depth + 1);
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (PASSWORD_LIKE_KEYS.test(k)) continue; // handled separately below — this loop is for firm-value scanning
      collectStrings(v, out, depth + 1);
    }
  }
}

function collectKeys(value: unknown, out: string[], depth = 0): void {
  if (depth > 6 || value == null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const v of value) collectKeys(v, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out.push(k);
    collectKeys(v, out, depth + 1);
  }
}

/**
 * Scans a tool's result for two things: (a) any object key that looks like a
 * stored credential (defense in depth — base.repo.ts's projection should
 * already prevent this at the query level), and (b) any string value that
 * resolves to a canonical firm NOT in scope.firms. (b) is heuristic — it
 * scans ALL strings, so a vendor name that happens to contain "Purab" as a
 * substring could false-positive; that is an acceptable false-positive rate
 * for a last-resort scan, and it is why resolveFirmAlias requires an exact
 * (not substring) match by default — see firmAliases.ts.
 */
export function scanOutputForLeaks(result: unknown, scope: Scope): ScanResult {
  const keys: string[] = [];
  collectKeys(result, keys);
  for (const k of keys) {
    if (PASSWORD_LIKE_KEYS.test(k)) {
      return { ok: false, reason: `Result contains a credential-like key: "${k}"` };
    }
  }

  // Admins with the full 9-firm scope can't leak a firm they're already allowed to see,
  // so skip the (relatively expensive) string scan for them.
  if (scope.firms.size >= 9) return { ok: true };

  const strings: string[] = [];
  collectStrings(result, strings);
  const aliasIndex = buildAliasIndex();
  for (const s of strings) {
    // Only check strings that look like a bare firm name/alias, not arbitrary prose —
    // otherwise a remarks field mentioning "we usually deal with Purab vendors" would
    // false-positive on every turn. Heuristic: short strings only.
    if (s.length > 40) continue;
    const resolved = resolveFirmAlias(s, aliasIndex);
    if (resolved && !scope.firms.has(resolved)) {
      return { ok: false, reason: `Result contains firm "${resolved}" which is outside the caller's scope.` };
    }
  }

  return { ok: true };
}
