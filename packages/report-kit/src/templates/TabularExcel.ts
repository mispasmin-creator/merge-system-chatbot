import ExcelJS from "exceljs";
import type { z } from "zod";
import type { ColumnSpecType, TabularListingSpec } from "../spec/schema.js";
import type { RenderContext } from "../chrome/MetadataBlock.js";
import { COLORS } from "../chrome/theme.js";
import { firmIdentityFor, GROUP_LETTERHEAD } from "../firms.js";
import { formatDate, formatDateTime } from "../format/date.js";
import { computeTotal, formatCell, highlightFor } from "../primitives/cellUtils.js";
import { computeAnalytics } from "../primitives/analytics.js";

type Spec = z.infer<typeof TabularListingSpec>;

function toArgb(hex: string): string {
  return `FF${hex.replace(/^#/, "").toUpperCase()}`;
}

/**
 * Prevents Excel formula injection when string cells start with `=`, `+`, `-`, `@`,
 * tab, or carriage return, while keeping normal numeric values untouched.
 */
function sanitizeExcelText(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function toExcelValueAndFormat(
  raw: unknown,
  col: ColumnSpecType,
  row: Record<string, unknown>
): { value: string | number; numFmt?: string } {
  if (raw == null || raw === "") return { value: "—" };

  switch (col.format) {
    case "inr0": {
      const n = Number(raw);
      return Number.isFinite(n) ? { value: n, numFmt: "₹#,##0" } : { value: sanitizeExcelText(String(raw)) };
    }
    case "inr2": {
      const n = Number(raw);
      return Number.isFinite(n) ? { value: n, numFmt: "₹#,##0.00" } : { value: sanitizeExcelText(String(raw)) };
    }
    case "int": {
      const n = Number(raw);
      return Number.isFinite(n) ? { value: Math.round(n), numFmt: "#,##0" } : { value: sanitizeExcelText(String(raw)) };
    }
    case "pct": {
      const n = Number(raw);
      return Number.isFinite(n) ? { value: n, numFmt: "0.0%" } : { value: sanitizeExcelText(String(raw)) };
    }
    case "qty": {
      const unit = col.unitKey ? (row[col.unitKey] as string | undefined) : undefined;
      if (!unit) {
        const n = Number(raw);
        // "#,##0.##" renders integers with a stray trailing "." in Excel (e.g. "275,520."), so pick per value.
        return Number.isFinite(n)
          ? { value: n, numFmt: Number.isInteger(n) ? "#,##0" : "#,##0.00" }
          : { value: sanitizeExcelText(String(raw)) };
      }
      return { value: sanitizeExcelText(formatCell(raw, col, row)) };
    }
    case "date":
      return { value: sanitizeExcelText(formatDate(raw as string | Date)) };
    case "datetime":
      return { value: sanitizeExcelText(formatDateTime(raw as string | Date)) };
    default:
      return { value: sanitizeExcelText(formatCell(raw, col, row)) };
  }
}

export async function renderTabularExcel(
  spec: Spec,
  rows: Array<Record<string, unknown>>,
  ctx: RenderContext
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Passary ERP Assistant";
  workbook.created = ctx.generatedAt;

  // Report mode: a Summary sheet FIRST (ExcelJS orders sheets by creation), filled from the same rows.
  const analytics = spec.report ? computeAnalytics(rows, spec.columns, spec.report.labelKey, spec.report.valueKey) : null;
  if (analytics) {
    const s = workbook.addWorksheet("Summary");
    const col = analytics.valueColumn;
    const lines: Array<[string, string | number]> = [
      ["Report", sanitizeExcelText(spec.title)],
      ["Generated", `${formatDateTime(ctx.generatedAt)} IST`],
      ["Records", analytics.count],
      [/^total\b/i.test(col.header) ? col.header : `Total ${col.header}`, analytics.total],
      ["Average", analytics.average],
      [`Highest (${sanitizeExcelText(analytics.highest.label)})`, analytics.highest.value],
      [`Lowest (${sanitizeExcelText(analytics.lowest.label)})`, analytics.lowest.value],
      ["Top 1 share %", analytics.topSharePct ?? "n/a"],
      ["Top 3 share %", analytics.top3SharePct ?? "n/a"],
    ];
    if (analytics.skipped > 0) lines.push(["Records without a numeric value (excluded)", analytics.skipped]);
    s.addRow(["Metric", "Value"]);
    s.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    s.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(COLORS.frame) } };
    for (const [k, v] of lines) {
      const r = s.addRow([k, v]);
      if (typeof v === "number") r.getCell(2).numFmt = Number.isInteger(v) ? "#,##0" : "#,##0.00";
      r.getCell(2).alignment = { horizontal: "right" };
    }

    // Ranked list: every record by name, so the Summary is readable on its own.
    const labelHeader = spec.columns.find((c) => c.key === analytics.labelKey)?.header ?? "Name";
    s.addRow([]);
    const listHeader = s.addRow(["Rank / " + sanitizeExcelText(labelHeader), sanitizeExcelText(col.header)]);
    listHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
    listHeader.fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(COLORS.frame) } };
    analytics.ranked.forEach((d, i) => {
      const r = s.addRow([`${i + 1}. ${sanitizeExcelText(d.label)}`, d.value]);
      r.getCell(2).numFmt = Number.isInteger(d.value) ? "#,##0" : "#,##0.00";
      r.getCell(2).alignment = { horizontal: "right" };
      if (i % 2 === 1) {
        r.eachCell((c) => {
          c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(COLORS.zebra) } };
        });
      }
    });

    const longest = Math.max(...analytics.ranked.map((d) => d.label.length + 5), 44);
    s.getColumn(1).width = Math.min(longest, 70);
    s.getColumn(2).width = 28;
    s.views = [{ state: "frozen", ySplit: 1 }];
  }

  const sheet = workbook.addWorksheet("Report", {
    views: [{ state: "frozen", ySplit: 8 }],
  });

  const colCount = Math.max(spec.columns.length, 1);
  const lastColLetter = sheet.getColumn(colCount).letter;
  const firmLabel = ctx.firmScope.length === 1 ? ctx.firmScope[0]! : "All Firms";
  const firm = firmIdentityFor(firmLabel);
  const letterheadTitle = firm.legalName ?? `${GROUP_LETTERHEAD.legalName} — ${firm.displayName}`;

  // Letterhead & title banner
  sheet.addRow([sanitizeExcelText(letterheadTitle)]);
  sheet.mergeCells(`A1:${lastColLetter}1`);
  sheet.getRow(1).font = { bold: true, size: 11, color: { argb: toArgb(COLORS.muted) } };

  sheet.addRow([sanitizeExcelText(spec.title)]);
  sheet.mergeCells(`A2:${lastColLetter}2`);
  sheet.getRow(2).font = { bold: true, size: 14, color: { argb: toArgb(COLORS.body) } };
  sheet.getRow(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(COLORS.titleBand) } };

  const subtitleText = spec.subtitle ? sanitizeExcelText(spec.subtitle) : "";
  sheet.addRow([subtitleText]);
  sheet.mergeCells(`A3:${lastColLetter}3`);
  sheet.getRow(3).font = { italic: true, size: 10, color: { argb: toArgb(COLORS.muted) } };

  const filterText = ctx.filters.length > 0 ? ctx.filters.map((f) => `${f.label}: ${f.value}`).join(" | ") : "None";
  sheet.addRow([
    sanitizeExcelText(
      `Generated by ${ctx.username} on ${formatDateTime(ctx.generatedAt)} IST — Firm scope: ${ctx.firmScope.join(", ")}`
    ),
  ]);
  sheet.mergeCells(`A4:${lastColLetter}4`);
  sheet.addRow([sanitizeExcelText(`Filters applied: ${filterText}`)]);
  sheet.mergeCells(`A5:${lastColLetter}5`);
  sheet.addRow([
    sanitizeExcelText(
      `${ctx.rowCount} row${ctx.rowCount === 1 ? "" : "s"} — Report ID: ${ctx.reportId} — Request ID: ${ctx.requestId}`
    ),
  ]);
  sheet.mergeCells(`A6:${lastColLetter}6`);

  for (const rIdx of [4, 5, 6]) {
    sheet.getRow(rIdx).font = { size: 9, color: { argb: toArgb(COLORS.muted) } };
  }

  sheet.addRow([]); // blank spacer row 7

  // Table header row 8
  const headerRow = sheet.addRow(spec.columns.map((c) => sanitizeExcelText(c.header)));
  headerRow.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(COLORS.frame) } };
  headerRow.alignment = { vertical: "middle" };
  headerRow.height = 22;
  spec.columns.forEach((col, idx) => {
    headerRow.getCell(idx + 1).alignment = { horizontal: col.align, vertical: "middle" };
  });

  // Track max width per column for auto-sizing
  const colWidths = spec.columns.map((c) => Math.max(c.header.length + 4, 12));

  if (rows.length === 0) {
    const emptyRow = sheet.addRow(["No matching records found for the selected criteria."]);
    sheet.mergeCells(`A${emptyRow.number}:${lastColLetter}${emptyRow.number}`);
    emptyRow.font = { italic: true, color: { argb: toArgb(COLORS.muted) } };
  } else {
    rows.forEach((row, rowIdx) => {
      const excelRow = sheet.addRow([]);
      spec.columns.forEach((col, colIdx) => {
        const raw = row[col.key];
        const { value, numFmt } = toExcelValueAndFormat(raw, col, row);
        const cell = excelRow.getCell(colIdx + 1);
        cell.value = value;
        if (numFmt) cell.numFmt = numFmt;
        cell.alignment = { horizontal: col.align, vertical: "middle" };

        const hl = highlightFor(
          spec.highlight?.filter((h) => h.when.col === col.key),
          row
        );
        const bg = hl.bg ?? (rowIdx % 2 === 1 ? COLORS.zebra : undefined);
        if (bg) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(bg) } };
        }
        cell.font = {
          size: 10,
          color: { argb: toArgb(hl.fg ?? COLORS.body) },
        };
        cell.border = {
          bottom: { style: "thin", color: { argb: toArgb(COLORS.hairline) } },
        };

        const displayLen = String(value).length + 3;
        if (displayLen > colWidths[colIdx]!) {
          colWidths[colIdx] = Math.min(displayLen, 48);
        }
      });
    });
  }

  // Totals section
  if (spec.totals && spec.totals.length > 0) {
    const totalsMap = new Map(spec.totals.map((t) => [t.col, t]));
    const totalRowValues = spec.columns.map((col, idx) => {
      const t = totalsMap.get(col.key);
      if (t) {
        const val = computeTotal(rows, t);
        return `${t.agg.toUpperCase()}: ${val.toLocaleString("en-IN")}`;
      }
      return idx === 0 ? "TOTALS" : "";
    });
    const totalRow = sheet.addRow(totalRowValues);
    totalRow.font = { bold: true, size: 10, color: { argb: toArgb(COLORS.body) } };
    spec.columns.forEach((col, idx) => {
      const cell = totalRow.getCell(idx + 1);
      cell.alignment = { horizontal: col.align, vertical: "middle" };
      cell.border = { top: { style: "thin", color: { argb: toArgb(COLORS.frame) } } };
    });
  }

  // Notes section
  if (spec.notes && spec.notes.length > 0) {
    sheet.addRow([]);
    for (const note of spec.notes) {
      const r = sheet.addRow([sanitizeExcelText(`• ${note}`)]);
      sheet.mergeCells(`A${r.number}:${lastColLetter}${r.number}`);
      r.font = { size: 9, color: { argb: toArgb(COLORS.muted) } };
    }
  }

  spec.columns.forEach((_, idx) => {
    sheet.getColumn(idx + 1).width = colWidths[idx];
  });

  // Filter dropdowns on the header row (row 8), covering the data rows only (not totals/notes).
  if (rows.length > 0) {
    sheet.autoFilter = {
      from: { row: 8, column: 1 },
      to: { row: 8 + rows.length, column: colCount },
    };
  }

  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
