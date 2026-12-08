/**
 * Aggregate tools (top_n / sum_where) return Prisma groupBy rows, i.e. NESTED:
 *   { vendorName: "X", _sum: { qty: 275520 } }
 * Report columns address a flat `row[col.key]`, so a column keyed `qty` or
 * `_sum.qty` would otherwise render "—" and total 0. Flattening exposes every
 * nested leaf both as a dotted path (`_sum.qty`) and — when it does not collide
 * with an existing top-level key — as its bare leaf name (`qty`).
 * Pure and deterministic: no data is invented, only re-addressed.
 */
type Row = Record<string, unknown>;

function isPlainObject(v: unknown): v is Row {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date) && Object.getPrototypeOf(v) === Object.prototype;
}

export function flattenRow(row: Row): Row {
  const out: Row = {};
  const leaves: Array<[string, string, unknown]> = [];

  const walk = (obj: Row, prefix: string, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (isPlainObject(v) && depth < 3) {
        walk(v, path, depth + 1);
      } else if (prefix) {
        leaves.push([path, k, v]);
      } else {
        out[k] = v;
      }
    }
  };
  walk(row, "", 0);

  for (const [path, leaf, value] of leaves) {
    out[path] = value;
    if (!(leaf in out)) out[leaf] = value;
  }
  return out;
}

export function flattenRows(rows: Row[]): Row[] {
  return rows.map(flattenRow);
}
