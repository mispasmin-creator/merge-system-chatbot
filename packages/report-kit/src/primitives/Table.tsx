/**
 * Repeating header, zebra rows, and the highlight DSL from spec/schema.ts —
 * mirroring the actual-vs-expected conditional colouring pattern already in
 * the app (systems/purchase/components/LabReport.jsx's didParseCell,
 * lines 358-401), now expressed declaratively instead of imperative cell code.
 */
import { View, Text } from "@react-pdf/renderer";
import type { ColumnSpecType } from "../spec/schema.js";
import { COLORS, fontFamilyFor } from "../chrome/theme.js";
import { formatCell, highlightFor, type HighlightRule } from "./cellUtils.js";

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
