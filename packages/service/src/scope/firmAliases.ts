/**
 * Canonical firm alias resolution — ONE table, TWO consumers: tenancy filtering
 * (firmScope.ts) and Hinglish entity resolution (lang/glossary.ts). Solving the
 * alias problem twice guarantees they drift, so it is solved exactly once here.
 *
 * Firm values in the ERP database are free text: no FK, no enum, 7 different
 * column shapes across 148 models, and real observed variants including the
 * " ORDER" suffix used by production/order data ("PMMPL ORDER" while
 * login.firm_name stores "Pmmpl"), "Madhya" as a legacy Pmmpl alias, and typos
 * like "PMMPl" / "RKl". See systems/production/context/AuthContext.tsx's
 * FIRM_MAP and docs/inventory-migration-notes.md for the source evidence.
 *
 * The backend's own normalizeFirmName (src/inventory/shared/inventorySync.service.js)
 * is NOT reusable here: it covers only 3 of 9 firms and uses `includes()`, which is
 * substring matching on a tenancy key — exactly the failure mode this module exists
 * to avoid (see CONTAINS_REQUIRES_REVIEW below).
 */

export const ALL_FIRMS_CANONICAL = [
  "Pmmpl",
  "Purab",
  "Rkl",
  "Refrasynth",
  "Refratech",
  "PMM Logisol",
  "PMM Retail",
  "PMM Infra",
  "PMM Ventures",
] as const;

export type CanonicalFirm = (typeof ALL_FIRMS_CANONICAL)[number];

export type MatchMode = "equals_insensitive" | "contains_insensitive";

export interface FirmMatcher {
  value: string;
  mode: MatchMode;
}

/**
 * Static, reviewed seed of firm aliases. `equals_insensitive` is the default and
 * safe operator. `contains_insensitive` entries are explicitly reviewed — a bare
 * substring match on a tenancy key is how "PMM Logisol" rows would leak into a
 * "Pmmpl" answer (the exact bug latent in the backend's normalizeFirmName).
 *
 * This seed is the STARTING point. The nightly firm census (jobs/firmCensus.ts)
 * finds real production values not covered here and writes them to FirmAlias in
 * the chat DB as `approved: false` proposals — they never self-activate. The
 * effective alias set at runtime is this seed UNIONED with rows from FirmAlias
 * where approved = true (see loadFirmAliases below).
 */
const SEED_ALIASES: Record<CanonicalFirm, FirmMatcher[]> = {
  Pmmpl: [
    { value: "Pmmpl", mode: "equals_insensitive" },
    { value: "PMMPL ORDER", mode: "equals_insensitive" },
    { value: "PMMPl", mode: "equals_insensitive" }, // observed typo
    { value: "Madhya", mode: "equals_insensitive" }, // legacy branch alias
    { value: "PMMMPL", mode: "equals_insensitive" }, // observed triple-M typo (docs/inventory-migration-notes.md)
  ],
  Purab: [
    { value: "Purab", mode: "equals_insensitive" },
    { value: "PURAB ORDER", mode: "equals_insensitive" },
    { value: "Purab Enterprise", mode: "equals_insensitive" },
  ],
  Rkl: [
    { value: "Rkl", mode: "equals_insensitive" },
    { value: "RKL ORDER", mode: "equals_insensitive" },
    { value: "RKl", mode: "equals_insensitive" }, // observed typo
    { value: "RKL Refractories", mode: "equals_insensitive" },
  ],
  Refrasynth: [
    { value: "Refrasynth", mode: "equals_insensitive" },
    { value: "REFRASYNTH ORDER", mode: "equals_insensitive" },
    { value: "Refrasynth Store", mode: "equals_insensitive" },
    { value: "REFRASYNTH MINERALS INDIA PRIVATE LIMITED", mode: "equals_insensitive" },
  ],
  Refratech: [{ value: "Refratech", mode: "equals_insensitive" }],
  "PMM Logisol": [{ value: "PMM Logisol", mode: "equals_insensitive" }],
  "PMM Retail": [{ value: "PMM Retail", mode: "equals_insensitive" }],
  "PMM Infra": [{ value: "PMM Infra", mode: "equals_insensitive" }],
  "PMM Ventures": [{ value: "PMM Ventures", mode: "equals_insensitive" }],
};

export function isCanonicalFirm(value: string): value is CanonicalFirm {
  return (ALL_FIRMS_CANONICAL as readonly string[]).includes(value);
}

/**
 * Loads the effective alias set: seed ∪ approved DB proposals. Call once per
 * request (or cache in Redis under `glossary:v{n}` per CLAUDE.md) — never inline
 * the seed alone in production once the census job is running, or approved
 * proposals from real data will be silently ignored.
 */
export interface AliasSource {
  canonicalFirm: string;
  matchValue: string;
  matchMode: MatchMode;
  approved: boolean;
}

export function buildAliasIndex(dbApprovedAliases: AliasSource[] = []): Map<CanonicalFirm, FirmMatcher[]> {
  const index = new Map<CanonicalFirm, FirmMatcher[]>();
  for (const firm of ALL_FIRMS_CANONICAL) {
    index.set(firm, [...SEED_ALIASES[firm]]);
  }
  for (const row of dbApprovedAliases) {
    if (!row.approved) continue; // proposals never auto-activate — see jobs/firmCensus.ts
    if (!isCanonicalFirm(row.canonicalFirm)) continue;
    const list = index.get(row.canonicalFirm)!;
    if (!list.some((m) => m.value.toLowerCase() === row.matchValue.toLowerCase())) {
      list.push({ value: row.matchValue, mode: row.matchMode });
    }
  }
  return index;
}

/**
 * Resolves a free-text firm string (from a question, or the login row) to its
 * canonical name, or null if unrecognised. Case/whitespace-insensitive on
 * `equals_insensitive` matchers; `contains_insensitive` matchers (rare, reviewed)
 * are checked only after every `equals_insensitive` matcher across all firms has
 * failed, so an exact match never loses to a looser substring match on another firm.
 */
export function resolveFirmAlias(
  raw: string,
  index: Map<CanonicalFirm, FirmMatcher[]>
): CanonicalFirm | null {
  const needle = raw.trim().toLowerCase();
  if (!needle) return null;

  for (const [firm, matchers] of index) {
    for (const m of matchers) {
      if (m.mode === "equals_insensitive" && m.value.trim().toLowerCase() === needle) {
        return firm;
      }
    }
  }
  for (const [firm, matchers] of index) {
    for (const m of matchers) {
      if (m.mode === "contains_insensitive" && needle.includes(m.value.trim().toLowerCase())) {
        return firm;
      }
    }
  }
  return null;
}

/**
 * Compiles a Prisma `where` fragment for a given field name and a set of
 * canonical firms, expanding each canonical firm to every alias matcher.
 * Prisma's `in: [...]` cannot express case-insensitive-or-trimmed matching,
 * so the predicate is an explicit OR of per-alias clauses.
 */
export function compileFirmPredicate(
  field: string,
  firms: Iterable<CanonicalFirm>,
  index: Map<CanonicalFirm, FirmMatcher[]>
): { OR: Array<Record<string, { equals?: string; contains?: string; mode: "insensitive" }>> } {
  const clauses: Array<Record<string, { equals?: string; contains?: string; mode: "insensitive" }>> = [];
  for (const firm of firms) {
    for (const m of index.get(firm) ?? []) {
      clauses.push({
        [field]:
          m.mode === "equals_insensitive"
            ? { equals: m.value, mode: "insensitive" }
            : { contains: m.value, mode: "insensitive" },
      });
    }
  }
  // Fail closed: a caller with an empty firm set gets a predicate that matches nothing,
  // never an unfiltered query. `{ OR: [] }` is falsy-empty in Prisma and matches every
  // row, so we guard explicitly.
  if (clauses.length === 0) {
    return { OR: [{ [field]: { equals: "__no_firm_access__", mode: "insensitive" } }] };
  }
  return { OR: clauses };
}
