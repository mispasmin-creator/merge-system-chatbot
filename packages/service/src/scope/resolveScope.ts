/**
 * resolveScope — THE SECURITY CORE of this service.
 *
 * The ONLY permitted caller of vendored/systemRegistry.js. That file is vendored
 * verbatim from the frontend (see scripts/vendor-system-registry.sh) so the bot's
 * page visibility can be proven identical to the UI's — but calling it directly at
 * a tool boundary is a cross-tenant leak by construction, because it is fail-open
 * in two documented ways:
 *
 *   1. parseUserPermissions() never reads login.firm_name. When page_access is a
 *      CSV string or a JSON array (not the {pageKey:{firms,readOnly}} object form),
 *      every granted page is assigned `firms: [...ALL_FIRMS]` — i.e. it silently
 *      grants all 9 firms regardless of what the user's firm_name column says.
 *
 *   2. hasPageAccess() returns `true` unconditionally when isAdmin OR isViewOnly,
 *      for ANY page and ANY firm argument — meaning "read-only" in the frontend's
 *      model means "read-only over everything", not "read-only over your assigned
 *      scope".
 *
 * This module fixes both by intersecting with login.firm_name and by deriving
 * pages/firms from data rather than trusting the two boolean flags to gate scope
 * (isAdmin/isViewOnly still gate WRITE ability conceptually, but this service is
 * read-only anyway — see CLAUDE.md's locked decision).
 *
 * Four deliberate, fail-closed divergences from the frontend (documented in
 * CLAUDE.md's "Reusing the frontend permission parser" section):
 *
 *   | Frontend                                   | Here                                   |
 *   |---------------------------------------------|-----------------------------------------|
 *   | isViewOnly → every page + every firm         | viewonly grants READ INTENT only; pages/firms still come from page_access + firm_name |
 *   | CSV/array page_access → firms: ALL_FIRMS     | firms come from login.firm_name, always intersected |
 *   | firm_name unused                             | always intersected — the narrower of the two axes wins |
 *   | ambiguous bare page token (declared by >1 system) | granted in every system declaring it (matches the UI), logged as `ambiguous_page_grant` |
 *
 * OPEN PRODUCT DECISION (raise with the business in week 1, per CLAUDE.md risk #4):
 * divergence #1 means a `viewonly` user will see LESS in the bot than their own
 * screens show them (all 9 firms → only their assigned firms). This is the correct
 * security posture, but it is a product decision, not an engineering one.
 */

import {
  ALL_FIRMS,
  SYSTEM_REGISTRY,
  parseUserPermissions,
  type ParsedPermissions,
} from "./vendored/systemRegistry.js";
import { parseFirmName, expandFirmNameAll } from "./parseFirmName.js";
import { resolveFirmAlias, type AliasSource, type CanonicalFirm, buildAliasIndex } from "./firmAliases.js";
import { createHash } from "node:crypto";

export interface LoginRow {
  id: number;
  username: string;
  role: string;
  page_access: string | null;
  firm_name: string;
  name: string | null;
}

/** `"system:pageKey"` — the page key alone is ambiguous (declared by up to 4 systems). */
export type SystemPageKey = string;

export interface Scope {
  loginId: number;
  username: string;
  isAdmin: boolean;
  isViewOnly: boolean;
  /** Systems the caller may query at all (union of systems declaring a granted page). */
  systems: ReadonlySet<string>;
  /** `"system:pageKey"` pairs the caller may query. */
  pages: ReadonlySet<SystemPageKey>;
  /** Canonical firms the caller may see, ALREADY intersected with firm_name. Never the "all" sentinel. */
  firms: ReadonlySet<CanonicalFirm>;
  /** Per-page firm grant, for tools that need finer-than-scope-wide firm filtering. */
  pageFirms: ReadonlyMap<SystemPageKey, ReadonlySet<CanonicalFirm>>;
  /** Stable hash of the resolved scope — a structural part of every cache key (see limits/cache.ts). */
  scopeHash: string;
  /** Pages granted with an ambiguous (multi-system) bare key — for audit, not for gating. */
  ambiguousPageGrants: string[];
}

function hashScope(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32);
}

/**
 * Every system in SYSTEM_REGISTRY that declares `pageKey` among its pages.
 * Page keys collide across systems ("Dashboard" is declared by 4 systems,
 * "Posting" by 2, "KYC" by 2) — a bare page_access token is genuinely ambiguous.
 * We resolve in the PERMISSIVE direction (grant in every system declaring it) to
 * match what the UI itself would show, and log the ambiguity for review rather
 * than silently guessing narrower than the UI.
 */
function systemsDeclaringPage(pageKey: string): string[] {
  const systems: string[] = [];
  for (const [sysKey, sysEntry] of Object.entries(SYSTEM_REGISTRY)) {
    if (sysEntry.pages.some((p) => p.key === pageKey)) {
      systems.push(sysKey);
    }
  }
  return systems;
}

/**
 * The backend recently introduced a genuine 3-tier role model — 'user' |
 * 'admin' | 'super_admin' (underscore) — see master-system-backend's
 * src/controllers/userController.js normalizeExplicitRole(), plus a
 * "single super_admin" invariant enforced there. The vendored frontend
 * parser (systemRegistry.js) predates this and only recognizes the string
 * "super admin" (a SPACE, not an underscore) or "admin" as admin-equivalent
 * — confirmed the frontend itself has not been updated for 'super_admin'
 * either (zero occurrences in that repo as of this check), so a real
 * super_admin user would silently fail the frontend's OWN admin check too.
 *
 * Rather than hand-edit the vendored file (which must stay a byte-for-byte
 * mirror — see vendored/systemRegistry.js's header), normalize the role
 * string here, in the one place already responsible for reconciling the
 * vendored parser's assumptions with real backend behavior.
 */
function normalizeRoleForVendoredParser(role: string): string {
  const r = role.trim().toLowerCase().replace(/[\s_-]/g, "");
  if (r === "superadmin") return "super admin"; // the vendored parser's recognized spelling
  return role;
}

export function resolveScope(login: LoginRow, approvedAliases: AliasSource[] = []): Scope {
  const raw: ParsedPermissions = parseUserPermissions(login.page_access, normalizeRoleForVendoredParser(login.role));
  const firmNameParsed = parseFirmName(login.firm_name);
  const firmNameRaw = expandFirmNameAll(firmNameParsed); // "all" sentinel expanded, never left as wildcard

  const aliasIndex = buildAliasIndex(approvedAliases);
  const firmsFromLogin = new Set<CanonicalFirm>();
  for (const raw2 of firmNameRaw) {
    const resolved = resolveFirmAlias(raw2, aliasIndex);
    if (resolved) firmsFromLogin.add(resolved);
    // Unresolved values are dropped, not defaulted to "all" — fail closed.
    // (A production monitor should alert on frequent drops; see jobs/firmCensus.ts.)
  }

  const systems = new Set<string>();
  const pages = new Set<SystemPageKey>();
  const pageFirms = new Map<SystemPageKey, Set<CanonicalFirm>>();
  const ambiguousPageGrants: string[] = [];

  if (raw.isAdmin) {
    // Admin: every system, every page — but firms are STILL intersected with firm_name.
    // An admin whose firm_name is "Purab" (not "all") only sees Purab, even though
    // page_access grants every page. This is the correct reading of the two-axis model.
    for (const [sysKey, sysEntry] of Object.entries(SYSTEM_REGISTRY)) {
      systems.add(sysKey);
      for (const page of sysEntry.pages) {
        const key: SystemPageKey = `${sysKey}:${page.key}`;
        pages.add(key);
        pageFirms.set(key, new Set(firmsFromLogin));
      }
    }
  } else {
    // isViewOnly does NOT short-circuit to "every page" here — divergence from the
    // frontend, documented above. Pages/firms still come from page_access + firm_name.
    for (const pageKey of raw.allowedPages) {
      const declaringSystems = systemsDeclaringPage(pageKey);
      if (declaringSystems.length === 0) continue; // unknown page key — grant nothing
      if (declaringSystems.length > 1) ambiguousPageGrants.push(pageKey);

      const entry = raw.pageFirmsMap[pageKey];
      // Divergence #1 fix: do NOT trust entry.firms defaulting to ALL_FIRMS. Intersect
      // with what login.firm_name actually says.
      const grantedFirmsRaw = entry?.firms ?? [...ALL_FIRMS];
      const grantedFirms = new Set<CanonicalFirm>();
      for (const f of grantedFirmsRaw) {
        const resolved = resolveFirmAlias(String(f), aliasIndex);
        if (resolved) grantedFirms.add(resolved);
      }
      const effective = new Set<CanonicalFirm>(
        [...grantedFirms].filter((f) => firmsFromLogin.has(f))
      );
      if (effective.size === 0) continue; // no overlap → no access to this page at all

      for (const sysKey of declaringSystems) {
        systems.add(sysKey);
        const key: SystemPageKey = `${sysKey}:${pageKey}`;
        pages.add(key);
        pageFirms.set(key, effective);
      }
    }
  }

  // Scope-wide firm set: the union of every page's effective firms. A tool that
  // needs "does this caller see this firm AT ALL, for ANY page" uses this; a tool
  // that needs page-specific firm scoping uses pageFirms.
  const scopeFirms = new Set<CanonicalFirm>();
  for (const set of pageFirms.values()) {
    for (const f of set) scopeFirms.add(f);
  }
  // Admin path already intersected firmsFromLogin per page above; for a genuinely
  // firm_name === "all" admin this equals the full canonical set, which is correct.

  const scope: Scope = {
    loginId: login.id,
    username: login.username,
    isAdmin: raw.isAdmin,
    isViewOnly: raw.isViewOnly,
    systems,
    pages,
    firms: scopeFirms,
    pageFirms,
    scopeHash: "", // filled below, after everything else is final
    ambiguousPageGrants,
  };

  const hashable = {
    loginId: scope.loginId,
    isAdmin: scope.isAdmin,
    isViewOnly: scope.isViewOnly,
    systems: [...scope.systems].sort(),
    pages: [...scope.pages].sort(),
    firms: [...scope.firms].sort(),
  };
  return { ...scope, scopeHash: hashScope(hashable) };
}

/**
 * Returns the set of canonical firms in scope for a SPECIFIC page, narrowed by an
 * optional caller-supplied `firmFilter` (which may only NARROW, never expand —
 * per the tool catalog's universal contract in CLAUDE.md: "no tool schema takes a
 * firm/user/tenant parameter for scope purposes"). A firmFilter value outside the
 * resolved set throws — the model must surface that as an error, never fall back
 * to "all".
 */
export class FirmNotInScopeError extends Error {
  constructor(firm: string) {
    super(`Firm "${firm}" is not in the caller's resolved scope.`);
    this.name = "FirmNotInScopeError";
  }
}

export function firmsForPage(
  scope: Scope,
  systemPageKey: SystemPageKey,
  firmFilter?: string
): ReadonlySet<CanonicalFirm> {
  const granted = scope.pageFirms.get(systemPageKey) ?? new Set<CanonicalFirm>();
  if (!firmFilter) return granted;
  const aliasIndex = buildAliasIndex();
  const resolved = resolveFirmAlias(firmFilter, aliasIndex);
  if (!resolved || !granted.has(resolved)) {
    throw new FirmNotInScopeError(firmFilter);
  }
  return new Set([resolved]);
}
