/**
 * Deterministic backend statistics for report mode. Every figure is computed
 * from the rows the data tool returned — the model never supplies a number.
 * Missing/non-numeric values are EXCLUDED (not treated as zero) and counted.
 */
import type { ColumnSpecType } from "../spec/schema.js";

type Row = Record<string, unknown>;

const NUMERIC_FORMATS = new Set(["qty", "int", "inr0", "inr2", "inrCompact", "pct", "days"]);

export interface ChartDatum {
  label: string;
  value: number;
}

export interface Analytics {
  labelKey: string;
  valueKey: string;
  valueColumn: ColumnSpecType;
  count: number;
  skipped: number;
  total: number;
  average: number;
  highest: ChartDatum;
  lowest: ChartDatum;
  /** Share of the total held by the single largest item, 0-100; null if total <= 0. */
  topSharePct: number | null;
  /** Share held by the three largest items, 0-100; null if total <= 0. */
  top3SharePct: number | null;
  /** Rows sorted by value desc, positive-or-zero values only. */
  ranked: ChartDatum[];
}

/** Picks label/value columns: honours explicit keys that exist, else the first text / first numeric column. */
export function resolveReportKeys(
  columns: ColumnSpecType[],
  labelKey?: string,
  valueKey?: string
): { label: ColumnSpecType; value: ColumnSpecType } | null {
  const byKey = new Map(columns.map((c) => [c.key, c]));
  let value = valueKey ? byKey.get(valueKey) : undefined;
  if (!value) value = columns.find((c) => NUMERIC_FORMATS.has(c.format));
  if (!value) return null;
  let label = labelKey ? byKey.get(labelKey) : undefined;
  if (!label || label.key === value.key) label = columns.find((c) => c.key !== value!.key && !NUMERIC_FORMATS.has(c.format));
  if (!label) label = columns.find((c) => c.key !== value!.key);
  if (!label) return null;
  return { label, value };
}

export function computeAnalytics(rows: Row[], columns: ColumnSpecType[], labelKey?: string, valueKey?: string): Analytics | null {
  const keys = resolveReportKeys(columns, labelKey, valueKey);
  if (!keys) return null;

  const data: ChartDatum[] = [];
  let skipped = 0;
  for (const r of rows) {
    const raw = r[keys.value.key];
    const n = raw == null || raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(n)) {
      skipped++;
      continue;
    }
    const lbl = r[keys.label.key];
    data.push({ label: lbl == null || lbl === "" ? "(blank)" : String(lbl), value: n });
  }
  if (data.length === 0) return null;

  const ranked = [...data].sort((a, b) => b.value - a.value);
  const total = data.reduce((s, d) => s + d.value, 0);
  const share = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : null);

  return {
    labelKey: keys.label.key,
    valueKey: keys.value.key,
    valueColumn: keys.value,
    count: data.length,
    skipped,
    total,
    average: total / data.length,
    highest: ranked[0]!,
    lowest: ranked[ranked.length - 1]!,
    topSharePct: share(ranked[0]!.value),
    top3SharePct: share(ranked.slice(0, 3).reduce((s, d) => s + d.value, 0)),
    ranked,
  };
}

/** Top N slices plus an aggregated "Others" slice; non-positive values are dropped (a pie cannot show them). */
export function pieSlices(ranked: ChartDatum[], max = 6): ChartDatum[] {
  const positive = ranked.filter((d) => d.value > 0);
  if (positive.length <= max) return positive;
  const head = positive.slice(0, max);
  const rest = positive.slice(max).reduce((s, d) => s + d.value, 0);
  return [...head, { label: "Others", value: rest }];
}
