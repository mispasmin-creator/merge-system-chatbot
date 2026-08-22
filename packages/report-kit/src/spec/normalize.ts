/**
 * Page geometry is DERIVED from column count, never chosen by the model
 * (spec/schema.ts's doc comment). Thresholds match the app's own existing
 * export conventions: LabReport.jsx:310 uses A3 landscape for its widest
 * table; simpler exports fit A4.
 */
import type { ColumnSpecType } from "./schema.js";

export interface PageGeometry {
  size: "A4" | "A3";
  orientation: "portrait" | "landscape";
  baseFontSize: number;
}

export function deriveGeometry(columns: ColumnSpecType[]): PageGeometry {
  const n = columns.length;
  if (n <= 6) return { size: "A4", orientation: "portrait", baseFontSize: 9 };
  if (n <= 12) return { size: "A4", orientation: "landscape", baseFontSize: 8 };
  return { size: "A3", orientation: "landscape", baseFontSize: 7 };
}

export const MAX_COLUMNS = 18;

/** Repairs a spec that exceeds the hard column cap by truncating with a note, rather than failing outright. */
export function capColumns(columns: ColumnSpecType[]): { columns: ColumnSpecType[]; truncatedCount: number } {
  if (columns.length <= MAX_COLUMNS) return { columns, truncatedCount: 0 };
  return { columns: columns.slice(0, MAX_COLUMNS), truncatedCount: columns.length - MAX_COLUMNS };
}
