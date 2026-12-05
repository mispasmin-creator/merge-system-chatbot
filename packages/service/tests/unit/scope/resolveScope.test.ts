/**
 * The security spec. Every `page_access` encoding × every `firm_name` encoding
 * that CLAUDE.md documents as observed in production must be covered here.
 * This table IS the review artifact for scope.ts — a reviewer should be able to
 * read this file top to bottom and know exactly what every login row shape does.
 */
import { describe, test, expect } from "bun:test";
import { resolveScope, type LoginRow } from "../../../src/scope/resolveScope.js";

function login(overrides: Partial<LoginRow>): LoginRow {
  return {
    id: 1,
    username: "test",
    role: "user",
    page_access: null,
    firm_name: "",
    name: null,
    ...overrides,
  };
}

describe("resolveScope — page_access encodings", () => {
  test('page_access "all" + role user → admin-equivalent, but firms still intersected with firm_name', () => {
    const scope = resolveScope(login({ page_access: "all", firm_name: "Purab" }));
    expect(scope.isAdmin).toBe(true);
    expect(scope.firms.has("Purab")).toBe(true);
    expect(scope.firms.has("Pmmpl")).toBe(false); // NOT granted — divergence #1 fix
    expect(scope.systems.size).toBeGreaterThan(0);
  });

  test('page_access "super admin" → isAdmin', () => {
    const scope = resolveScope(login({ page_access: "super admin", firm_name: "all" }));
    expect(scope.isAdmin).toBe(true);
    expect(scope.firms.size).toBe(9); // firm_name "all" expands to all 9 canonical firms
  });

  test('role "admin" alone (page_access null) → isAdmin', () => {
    const scope = resolveScope(login({ role: "admin", page_access: null, firm_name: "all" }));
    expect(scope.isAdmin).toBe(true);
  });

  test('role "super_admin" (underscore — the backend\'s real 3-tier spelling) → isAdmin', () => {
    // The backend now assigns 'super_admin' as a genuine third tier (see
    // normalizeExplicitRole in master-system-backend's userController.js),
    // but the vendored frontend parser only recognizes "super admin" (a
    // space). resolveScope must normalize this itself so a real super_admin
    // user isn't silently under-scoped.
    const scope = resolveScope(login({ role: "super_admin", page_access: null, firm_name: "all" }));
    expect(scope.isAdmin).toBe(true);
    expect(scope.firms.size).toBe(9);
  });

  test('role "SUPER-ADMIN" (any case/separator variant) → isAdmin', () => {
    const scope = resolveScope(login({ role: "SUPER-ADMIN", page_access: null, firm_name: "all" }));
    expect(scope.isAdmin).toBe(true);
  });

  test('page_access "viewonly" does NOT grant every firm — divergence #1', () => {
    const scope = resolveScope(login({ page_access: "viewonly", firm_name: "Purab" }));
    expect(scope.isViewOnly).toBe(true);
    // isViewOnly with a bare string page_access means allowedPages is empty upstream
    // (the vendored parser's "viewonly" branch doesn't populate pageFirmsMap at all),
    // so there is nothing to grant — this documents that exact behavior.
    expect(scope.pages.size).toBe(0);
  });

  test("JSON object page_access with explicit firms is honored and intersected with firm_name", () => {
    const pageAccess = JSON.stringify({
      Indent: { firms: ["Purab", "Pmmpl"], readOnly: false },
    });
    const scope = resolveScope(login({ page_access: pageAccess, firm_name: "Purab" }));
    expect(scope.isAdmin).toBe(false);
    // Indent is declared by purchase — granted firms = {Purab, Pmmpl} ∩ {Purab} = {Purab}
    expect(scope.pages.has("purchase:Indent")).toBe(true);
    const granted = scope.pageFirms.get("purchase:Indent");
    expect(granted?.has("Purab")).toBe(true);
    expect(granted?.has("Pmmpl")).toBe(false);
  });

  test(
    "JSON ARRAY page_access defaults firms to ALL_FIRMS upstream — divergence #1 fix must " +
      "intersect with firm_name, not trust the default",
    () => {
      const pageAccess = JSON.stringify(["Indent"]);
      const scope = resolveScope(login({ page_access: pageAccess, firm_name: "Rkl" }));
      const granted = scope.pageFirms.get("purchase:Indent");
      expect(granted?.has("Rkl")).toBe(true);
      expect(granted?.has("Pmmpl")).toBe(false); // would be true if we trusted the [...ALL_FIRMS] default
      expect(granted?.size).toBe(1);
    }
  );

  test(
    "CSV page_access ALSO defaults firms to ALL_FIRMS upstream — same fix applies",
    () => {
      const scope = resolveScope(login({ page_access: "Indent, Dashboard", firm_name: "Refrasynth" }));
      const granted = scope.pageFirms.get("purchase:Indent");
      expect(granted?.has("Refrasynth")).toBe(true);
      expect(granted?.size).toBe(1);
    }
  );

  test("malformed JSON (starts with { but invalid) falls back to CSV split, still intersected", () => {
    const scope = resolveScope(login({ page_access: "{not valid json,Indent", firm_name: "Rkl" }));
    // The vendored parser's catch-branch splits the raw string on commas as page keys.
    // We only assert our OWN invariant holds regardless of what keys came out: nothing
    // is ever granted a firm outside firm_name.
    for (const set of scope.pageFirms.values()) {
      for (const f of set) expect(f).toBe("Rkl");
    }
  });

  test("no page_access, no role → zero systems, zero pages, zero firms", () => {
    const scope = resolveScope(login({ page_access: null, role: "user", firm_name: "all" }));
    expect(scope.isAdmin).toBe(false);
    expect(scope.pages.size).toBe(0);
    expect(scope.systems.size).toBe(0);
  });
});

describe("resolveScope — firm_name encodings", () => {
  test('firm_name "all" expands to all 9 canonical firms for an admin', () => {
    const scope = resolveScope(login({ page_access: "all", firm_name: "all" }));
    expect(scope.firms.size).toBe(9);
  });

  test("firm_name as JSON array of firms", () => {
    const scope = resolveScope(
      login({ page_access: "all", firm_name: JSON.stringify(["Purab", "Rkl"]) })
    );
    expect(scope.firms.has("Purab")).toBe(true);
    expect(scope.firms.has("Rkl")).toBe(true);
    expect(scope.firms.size).toBe(2);
  });

  test("firm_name as CSV string, with real-world aliasing (PMMPL ORDER, RKl typo)", () => {
    const scope = resolveScope(login({ page_access: "all", firm_name: "PMMPL ORDER, RKl" }));
    expect(scope.firms.has("Pmmpl")).toBe(true);
    expect(scope.firms.has("Rkl")).toBe(true);
    expect(scope.firms.size).toBe(2);
  });

  test("firm_name with an unrecognised value is DROPPED, not defaulted to all", () => {
    const scope = resolveScope(login({ page_access: "all", firm_name: "TotallyUnknownFirmXYZ" }));
    expect(scope.firms.size).toBe(0); // fail closed
  });

  test("empty firm_name → zero firms even for a nominal admin", () => {
    const scope = resolveScope(login({ page_access: "all", firm_name: "" }));
    expect(scope.firms.size).toBe(0);
  });
});

describe("resolveScope — ambiguous page keys", () => {
  test('a bare page key declared by multiple systems (e.g. "Dashboard") grants in every declaring system, logged', () => {
    const pageAccess = JSON.stringify({ Dashboard: { firms: ["Pmmpl"], readOnly: false } });
    const scope = resolveScope(login({ page_access: pageAccess, firm_name: "Pmmpl" }));
    const dashboardGrants = [...scope.pages].filter((p) => p.endsWith(":Dashboard"));
    // Whatever systems declare "Dashboard" in the real registry, the grant must appear
    // in ALL of them (permissive direction — matches what the UI would show), and the
    // ambiguity must be recorded for audit.
    expect(dashboardGrants.length).toBeGreaterThan(0);
    if (dashboardGrants.length > 1) {
      expect(scope.ambiguousPageGrants).toContain("Dashboard");
    }
  });
});

describe("resolveScope — determinism and scopeHash", () => {
  test("identical login rows produce identical scopeHash", () => {
    const a = resolveScope(login({ page_access: "all", firm_name: "Purab" }));
    const b = resolveScope(login({ page_access: "all", firm_name: "Purab" }));
    expect(a.scopeHash).toBe(b.scopeHash);
  });

  test("different firm_name produces a different scopeHash", () => {
    const a = resolveScope(login({ page_access: "all", firm_name: "Purab" }));
    const b = resolveScope(login({ page_access: "all", firm_name: "Rkl" }));
    expect(a.scopeHash).not.toBe(b.scopeHash);
  });
});

describe("resolveScope — enabled modules (scope/enabledModules.ts)", () => {
  test("an admin only gets the enabled modules, never store/payment/etc.", () => {
    const scope = resolveScope(login({ role: "admin", page_access: "all", firm_name: "all" }));
    expect([...scope.systems].sort()).toEqual(["inventory", "order", "production", "purchase"]);
    for (const p of scope.pages) expect(p.startsWith("store:") || p.startsWith("payment:")).toBe(false);
  });

  test("a user whose only page is in a disabled module gets no access at all", () => {
    const scope = resolveScope(login({ page_access: JSON.stringify({ "store-issue": { firms: ["Purab"] } }), firm_name: "Purab" }));
    expect(scope.systems.size).toBe(0);
    expect(scope.pages.size).toBe(0);
    expect(scope.firms.size).toBe(0);
  });

  test("a user with pages in both keeps only the enabled module", () => {
    const scope = resolveScope(
      login({ page_access: JSON.stringify({ Indent: { firms: ["Purab"] }, "store-issue": { firms: ["Purab"] } }), firm_name: "Purab" })
    );
    expect([...scope.systems]).toEqual(["purchase"]);
    expect(scope.firms.has("Purab")).toBe(true);
  });
});
