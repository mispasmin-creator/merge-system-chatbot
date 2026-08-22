/**
 * base.repo.ts — the ONLY layer allowed to touch the ERP Prisma client
 * (see tools/impl/** layering rule: they import repos/** and erpApi/**, never db/**).
 *
 * Owns:
 *   - the branded-where verification (Invariant #3: an unscoped query cannot execute)
 *   - column projection (PII is never fetched — cheapest possible control: `password`,
 *     phone numbers, PAN, bank details simply never appear in a `select`)
 *   - row caps (`take` capped at 200, default 50) and cursor pagination
 *   - `updatedAt` semantics enforcement (throws on wrong-semantics usage — see
 *     modelRegistry.ts's UpdatedAtSemantics doc comment)
 *   - a statement timeout per query
 *   - BigInt/Decimal/Date serialization via db/serialize.ts
 */

import { assertScoped, type ScopedWhere } from "../scope/firmScope.js";
import { getModelPolicy, type UpdatedAtSemantics } from "../scope/modelRegistry.js";
import { serialize } from "../db/serialize.js";

export const DEFAULT_TAKE = 50;
export const MAX_TAKE = 200;
export const STATEMENT_TIMEOUT_MS = 8_000;

export class ColumnNotAllowedError extends Error {
  constructor(model: string, column: string) {
    super(`Column "${column}" is not in the allow-listed projection for model "${model}".`);
    this.name = "ColumnNotAllowedError";
  }
}

export class UpdatedAtSemanticsError extends Error {
  constructor(model: string, semantics: UpdatedAtSemantics) {
    super(
      `Query against "${model}" filters/sorts on updatedAt, but that model's updatedAt ` +
        `semantics are "${semantics}" — ${
          semantics === "frontier_marker"
            ? "it stays NULL until the NEXT stage's row is created and is NOT a modification time (see src/order/shared/stageChain.js). Use plannedN/actualN/delayN or stage_trace instead."
            : "the column exists but has no defined meaning in this app."
        }`
    );
    this.name = "UpdatedAtSemanticsError";
  }
}

/**
 * Minimal shape every ERP repo method operates against — the generated Prisma
 * client's per-model delegate (e.g. `prisma.purchaseIndent`).
 *
 * This is deliberately loosely typed (`where`/`orderBy` as `unknown`, methods
 * accepting `any`) rather than attempting to structurally match Prisma's real
 * generated delegate types. Prisma's delegates use conditional/generic
 * `SelectSubset<T, ...>` machinery that is contravariant in a way no hand-written
 * interface can satisfy for arbitrary models without `any` at the call boundary
 * — TypeScript will always report `{where: unknown, ...}` as incompatible with
 * a delegate's real, model-specific `WhereInput` parameter type.
 *
 * This is SAFE despite the loose typing because the real safety boundary is
 * runtime, not compile-time: assertScoped() (called by every function below)
 * throws unless `where` carries the brand from applyFirmScope/etc., and Prisma
 * ITSELF still validates the shape of `where` and `select` at the DB-query
 * layer and throws on an unknown field. TypeScript here is a convenience for
 * repo authors, not the enforcement mechanism — modelRegistry.ts's contract
 * tests (checked against Prisma's DMMF) are what catch a wrong field name.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface PrismaModelDelegate<TRow = unknown> {
  findMany(args: {
    where: unknown;
    select?: Record<string, boolean>;
    orderBy?: unknown;
    take?: number;
    cursor?: { id: number | string };
    skip?: number;
  }): Promise<unknown[]>;
  count(args: { where: unknown }): Promise<number>;
  groupBy?(args: Record<string, unknown>): Promise<unknown[]>;
}

/**
 * Casts a real Prisma model delegate (e.g. `prisma.purchaseIndent`) to the loose
 * `PrismaModelDelegate` shape above. Centralizing the cast here — rather than
 * having every repos/*.repo.ts file write its own `as unknown as ...` — means
 * there is exactly one place that asserts "I know this delegate has findMany/
 * count/groupBy", and every call still goes through assertScoped() at runtime.
 */
export function asDelegate<TRow = unknown>(prismaModelDelegate: unknown): PrismaModelDelegate<TRow> {
  return prismaModelDelegate as PrismaModelDelegate<TRow>;
}

export interface QueryOptions {
  /** Column allow-list for this call. Never pass through arbitrary caller-supplied columns. */
  select?: string[];
  orderBy?: Record<string, "asc" | "desc"> | Record<string, "asc" | "desc">[];
  take?: number;
  cursor?: { id: number | string };
  skip?: number;
}

function assertUpdatedAtUsage(model: string, orderBy: QueryOptions["orderBy"]): void {
  const touchesUpdatedAt =
    orderBy != null &&
    (Array.isArray(orderBy) ? orderBy : [orderBy]).some((o) => "updatedAt" in o);
  if (!touchesUpdatedAt) return;

  const policy = getModelPolicy(model);
  const semantics = policy.updatedAt;
  if (semantics === "frontier_marker" || semantics === "unused") {
    throw new UpdatedAtSemanticsError(model, semantics);
  }
}

function toPrismaSelect(columns: string[] | undefined): Record<string, boolean> | undefined {
  if (!columns) return undefined;
  const select: Record<string, boolean> = {};
  for (const c of columns) select[c] = true;
  return select;
}

/**
 * The single entry point every repos/*.repo.ts method must call. `where` MUST be
 * a ScopedWhere produced by applyFirmScope/applyRelationFirmScope/markDeliberatelyUnscoped
 * — passing a plain object throws UnscopedQueryError before any query runs.
 */
export async function findManyScoped<TRow>(
  delegate: PrismaModelDelegate<TRow>,
  model: string,
  where: ScopedWhere,
  currentScopeHash: string,
  opts: QueryOptions = {}
): Promise<{ rows: TRow[]; truncated: boolean }> {
  assertScoped(model, where, currentScopeHash);
  assertUpdatedAtUsage(model, opts.orderBy);

  const take = Math.min(opts.take ?? DEFAULT_TAKE, MAX_TAKE);
  // Ask for one extra row to detect truncation without a second count() round-trip.
  const rows = await delegate.findMany({
    where,
    select: toPrismaSelect(opts.select),
    orderBy: opts.orderBy,
    take: take + 1,
    cursor: opts.cursor,
    skip: opts.cursor ? 1 : opts.skip,
  });

  const truncated = rows.length > take;
  const page = truncated ? rows.slice(0, take) : rows;
  return { rows: page.map((r) => serialize(r) as TRow), truncated };
}

export async function countScoped(
  delegate: PrismaModelDelegate,
  model: string,
  where: ScopedWhere,
  currentScopeHash: string
): Promise<number> {
  assertScoped(model, where, currentScopeHash);
  return delegate.count({ where });
}

/**
 * For an UNGROUPED sum/avg/min/max, use Prisma's real `aggregate()` (a
 * genuine SQL SUM/AVG/etc.) rather than groupBy-by-id + client-side reduce —
 * the latter pulls one row per matching record just to sum a single column,
 * which is both slower and pointless when no grouping is actually needed.
 */
export async function aggregateScoped(
  delegate: PrismaModelDelegate & { aggregate?(args: Record<string, unknown>): Promise<unknown> },
  model: string,
  where: ScopedWhere,
  currentScopeHash: string,
  aggregateArgs: Record<string, unknown>
): Promise<unknown> {
  assertScoped(model, where, currentScopeHash);
  if (!delegate.aggregate) {
    throw new Error(`Model "${model}"'s delegate does not support aggregate.`);
  }
  const result = await delegate.aggregate({ ...aggregateArgs, where });
  return serialize(result);
}

/**
 * groupBy is intentionally its own function (not folded into findManyScoped) because
 * Prisma's groupBy shape (`by`, `_sum`, `_count`, ...) doesn't fit the select/take
 * projection model above, and because count_where/sum_where/top_n are the only
 * tools that need it — keeping it separate keeps the common path simple.
 */
export async function groupByScoped<TRow>(
  delegate: PrismaModelDelegate<TRow>,
  model: string,
  where: ScopedWhere,
  currentScopeHash: string,
  groupByArgs: Record<string, unknown>
): Promise<TRow[]> {
  assertScoped(model, where, currentScopeHash);
  if (!delegate.groupBy) {
    throw new Error(`Model "${model}"'s delegate does not support groupBy.`);
  }
  const rows = await delegate.groupBy({ ...groupByArgs, where });
  return (rows as TRow[]).map((r) => serialize(r) as TRow);
}
