/**
 * The firms a caller may see in one system: the union of the firms granted on each of their
 * pages in that system, optionally narrowed to one firm they name. Shared by the tools that
 * work across a whole system (pending_by_stage, pending_items, business_summary) so the rule
 * lives in one place. A firm outside the grant is an error, never a silent fallback to "all".
 */
import type { CanonicalFirm } from "../scope/firmAliases.js";
import { FirmNotInScopeError, type Scope } from "../scope/resolveScope.js";

export type FirmsResult = { ok: true; firms: CanonicalFirm[] } | { ok: false; error: string };

export function firmsForSystem(scope: Scope, system: string, firmFilter?: string | null): FirmsResult {
  if (!scope.systems.has(system)) return { ok: true, firms: [] };
  const unioned = new Set<string>();
  for (const page of scope.pages) {
    if (!page.startsWith(`${system}:`)) continue;
    for (const firm of scope.pageFirms.get(page) ?? []) unioned.add(firm);
  }
  const firms = [...unioned] as CanonicalFirm[];
  if (!firmFilter) return { ok: true, firms };
  const match = firms.find((f) => f.toLowerCase() === firmFilter.trim().toLowerCase());
  if (!match) return { ok: false, error: new FirmNotInScopeError(firmFilter).message };
  return { ok: true, firms: [match] };
}
