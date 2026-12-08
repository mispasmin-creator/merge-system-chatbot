import type { z } from "zod";
import type { ColumnSpecType, HighlightRule as HighlightRuleSchema, TotalSpec } from "../spec/schema.js";
import { HIGHLIGHT_COLORS } from "../chrome/theme.js";
import { inr0, inr2, inrCompact, intFmt, qty, pct, boolFmt, days as daysFmt } from "../format/number.js";
import { formatDate, formatDateTime } from "../format/date.js";

export type HighlightRule = z.infer<typeof HighlightRuleSchema>;
export type TotalRule = z.infer<typeof TotalSpec>;

export function formatCell(value: unknown, col: ColumnSpecType, row: Record<string, unknown>): string {
  if (value == null) return "—";
  switch (col.format) {
    case "inr0":
      return inr0(Number(value));
    case "inr2":
      return inr2(Number(value));
    case "inrCompact":
      return inrCompact(Number(value));
    case "int":
      return intFmt(Number(value));
    case "qty":
      return qty(Number(value), col.unitKey ? (row[col.unitKey] as string | undefined) : undefined);
    case "pct":
      return pct(Number(value));
    case "date":
      return formatDate(value as string | Date);
    case "datetime":
      return formatDateTime(value as string | Date);
    case "days":
      return daysFmt(Number(value));
    case "bool":
      return boolFmt(Boolean(value));
    default:
      return String(value);
  }
}

export function evaluateHighlight(rule: HighlightRule, row: Record<string, unknown>): boolean {
  const left = row[rule.when.col];
  const right = rule.when.colRef ? row[rule.when.colRef] : rule.when.value;

  switch (rule.when.op) {
    case "eq":
      return left === right;
    case "ne":
      return left !== right;
    case "gt":
      return Number(left) > Number(right);
    case "gte":
      return Number(left) >= Number(right);
    case "lt":
      return Number(left) < Number(right);
    case "lte":
      return Number(left) <= Number(right);
    case "empty":
      return left == null || left === "";
    case "notEmpty":
      return left != null && left !== "";
    default:
      return false;
  }
}

export function highlightFor(rules: HighlightRule[] | undefined, row: Record<string, unknown>): { bg?: string; fg?: string } {
  if (!rules) return {};
  for (const rule of rules) {
    if (evaluateHighlight(rule, row)) {
      const s = HIGHLIGHT_COLORS[rule.style];
      return { bg: s.bg, fg: s.fg };
    }
  }
  return {};
}

export function computeTotal(rows: Array<Record<string, unknown>>, total: TotalRule): number {
  if (total.agg === "count") return rows.length;
  const values = rows.map((r) => Number(r[total.col]) || 0);
  const sum = values.reduce((a, b) => a + b, 0);
  return total.agg === "avg" ? sum / (values.length || 1) : sum;
}
