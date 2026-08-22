/**
 * The enforcement mechanism for Invariant #3 (CLAUDE.md): "An unscoped query
 * cannot execute." A tool author who forgets to call applyFirmScope() gets a
 * thrown UnscopedQueryError on the FIRST test run — never a leak in production.
 *
 * This is deliberately a runtime brand, not just a TypeScript type, because the
 * failure mode we're defending against is a human mistake in tools/impl/*.ts,
 * and TypeScript types are erased at runtime — a `where` object that merely
 * LOOKS like a ScopedWhere but was constructed by hand (e.g. by copy-pasting an
 * existing tool and forgetting the wrapper call) must still be rejected.
 */

import type { CanonicalFirm } from "./firmAliases.js";
import { compileFirmPredicate, buildAliasIndex, type AliasSource } from "./firmAliases.js";

/** Not exported — the only way to produce a value bearing this symbol is applyFirmScope(). */
const SCOPED = Symbol("firmScopeApplied");

export interface ScopeBrand {
  model: string;
  scopeHash: string;
}

export type ScopedWhere<W extends object = Record<string, unknown>> = W & {
  readonly [SCOPED]: ScopeBrand;
};

export class UnscopedQueryError extends Error {
  constructor(model: string) {
    super(
      `Query against model "${model}" has no firm scope applied. ` +
        `Every repo method must call applyFirmScope() before querying — see repos/base.repo.ts.`
    );
    this.name = "UnscopedQueryError";
  }
}

export class ScopeMismatchError extends Error {
  constructor() {
    super(
      "A branded where clause was built for a different scope than the current request's. " +
        "This usually means a cached/reused where object crossed a request boundary."
    );
    this.name = "ScopeMismatchError";
  }
}

/**
 * Wraps a Prisma `where` object with the firm predicate for `field`, restricted
 * to `firms`, and brands the result so repos/base.repo.ts can verify it was
 * actually applied. `firms` must already be the FINAL resolved set for this
 * query (from resolveScope.ts / firmsForPage) — this function does not consult
 * the caller's question text in any way, by design.
 */
export function applyFirmScope<W extends object>(
  model: string,
  field: string,
  firms: Iterable<CanonicalFirm>,
  scopeHash: string,
  where: W = {} as W,
  aliasIndex?: ReturnType<typeof buildAliasIndex>
): ScopedWhere<W> {
  const index = aliasIndex ?? buildAliasIndex();
  const predicate = compileFirmPredicate(field, firms, index);
  return {
    ...where,
    ...predicate,
    [SCOPED]: { model, scopeHash },
  } as ScopedWhere<W>;
}

/**
 * For `strategy: 'relation'` models — compiles the SAME firm predicate but nested
 * under a relation path, e.g. path=['lift','indent'], field='firmName' produces
 * `{ lift: { is: { indent: { is: { OR: [...] } } } } }`. Nullable relations get
 * `is:` explicitly so a null parent EXCLUDES the row rather than including it
 * (Prisma's default `{ relation: { field: ... } }` shorthand would otherwise be
 * ambiguous about null-parent semantics on optional relations).
 */
export function applyRelationFirmScope<W extends object>(
  model: string,
  path: string[],
  field: string,
  firms: Iterable<CanonicalFirm>,
  scopeHash: string,
  where: W = {} as W,
  aliasIndex?: ReturnType<typeof buildAliasIndex>
): ScopedWhere<W> {
  const index = aliasIndex ?? buildAliasIndex();
  const predicate = compileFirmPredicate(field, firms, index);

  let nested: Record<string, unknown> = predicate;
  for (let i = path.length - 1; i >= 0; i--) {
    const relationField = path[i];
    if (!relationField) continue; // defensive; path is caller-supplied from modelRegistry.ts literals
    nested = { [relationField]: { is: nested } };
  }

  return {
    ...where,
    ...nested,
    [SCOPED]: { model, scopeHash },
  } as ScopedWhere<W>;
}

/**
 * Marks a query as deliberately unscoped for a model whose modelRegistry.ts
 * strategy is 'unscopable' with policy 'global_with_caveat' or
 * 'global_if_full_scope'. This is the ONLY other legitimate way to produce a
 * branded where — every caller of this function is reviewed, because it is the
 * one escape hatch from firm filtering that exists in this codebase.
 */
export function markDeliberatelyUnscoped<W extends object>(
  model: string,
  scopeHash: string,
  where: W = {} as W
): ScopedWhere<W> {
  return { ...where, [SCOPED]: { model, scopeHash } } as ScopedWhere<W>;
}

/** Used only by repos/base.repo.ts to verify the brand before executing a query. */
export function assertScoped(model: string, where: unknown, currentScopeHash: string): void {
  const brand = (where as Record<symbol, ScopeBrand> | null | undefined)?.[SCOPED];
  if (!brand) {
    throw new UnscopedQueryError(model);
  }
  if (brand.model !== model) {
    throw new UnscopedQueryError(`${model} (branded for ${brand.model})`);
  }
  if (brand.scopeHash !== currentScopeHash) {
    throw new ScopeMismatchError();
  }
}

export { SCOPED as __SCOPED_SYMBOL_FOR_TESTS_ONLY };
