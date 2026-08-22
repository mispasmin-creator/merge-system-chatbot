/**
 * Repeating header, zebra rows, and the highlight DSL from spec/schema.ts —
 * mirroring the actual-vs-expected conditional colouring pattern already in
 * the app (systems/purchase/components/LabReport.jsx's didParseCell,
 * lines 358-401), now expressed declaratively instead of imperative cell code.
 */
import { View, Text } from "@react-pdf/renderer";
import type { z } from "zod";
import type { ColumnSpecType, HighlightRule as HighlightRuleSchema } from "../spec/schema.js";
import { styles, COLORS, HIGHLIGHT_COLORS, fontFamilyFor } from "../chrome/theme.js";

type HighlightRule = z.infer<typeof HighlightRuleSchema>;
import { inr0, inr2, inrCompact, intFmt, qty, pct, boolFmt, days as daysFmt } from "../format/number.js";
import { formatDate, formatDateTime } from "../format/date.js";

function formatCell(value: unknown, col: ColumnSpecType, row: Record<string, unknown>): string {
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

function evaluateHighlight(rule: HighlightRule, row: Record<string, unknown>): boolean {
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

function highlightFor(rules: HighlightRule[] | undefined, row: Record<string, unknown>): { bg?: string; fg?: string } {
  if (!rules) return {};
  for (const rule of rules) {
    if (evaluateHighlight(rule, row)) {
      const s = HIGHLIGHT_COLORS[rule.style];
      return { bg: s.bg, fg: s.fg };
    }
  }
  return {};
}

export interface TableProps {
  columns: ColumnSpecType[];
  rows: Array<Record<string, unknown>>;
  highlight?: HighlightRule[];
}

const totalWeight = (columns: ColumnSpecType[]) => columns.reduce((sum, c) => sum + c.width, 0);

export function Table({ columns, rows, highlight }: TableProps) {
  const weightSum = totalWeight(columns);
  return (
    <View>
      <View style={{ flexDirection: "row", backgroundColor: COLORS.frame, paddingVertical: 3 }} wrap={false}>
        {columns.map((col) => (
          <Text
            key={col.key}
            style={{
              width: `${(col.width / weightSum) * 100}%`,
              color: "#ffffff",
              fontSize: 8,
              fontWeight: 700,
              paddingHorizontal: 3,
              textAlign: col.align,
            }}
          >
            {col.header}
          </Text>
        ))}
      </View>
      {rows.map((row, i) => {
        const zebra = i % 2 === 1 ? COLORS.zebra : undefined;
        return (
          <View key={i} style={{ flexDirection: "row", backgroundColor: zebra, borderBottomWidth: 0.5, borderBottomColor: COLORS.hairline }} wrap={false}>
            {columns.map((col) => {
              const raw = row[col.key];
              const hl = highlightFor(highlight?.filter((h) => h.when.col === col.key), row);
              return (
                <Text
                  key={col.key}
                  style={{
                    width: `${(col.width / weightSum) * 100}%`,
                    fontSize: 8,
                    paddingHorizontal: 3,
                    paddingVertical: 2,
                    textAlign: col.align,
                    backgroundColor: hl.bg,
                    color: hl.fg ?? COLORS.body,
                    fontFamily: fontFamilyFor(String(raw ?? "")),
                  }}
                >
                  {formatCell(raw, col, row)}
                </Text>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}
