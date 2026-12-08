import { describe, test, expect } from "bun:test";
import ExcelJS from "exceljs";
import { renderExcelReport, InvalidReportSpecError, UnknownResultSetError, type RenderContext } from "../src/index.js";

function baseCtx(overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    username: "test_user",
    firmScope: ["Purab"],
    generatedAt: new Date("2026-11-15T10:00:00Z"),
    filters: [{ label: "Period", value: "Nov 2026" }],
    rowCount: 2,
    rowsSuppressed: 0,
    reportId: "RPT-XLSX-001",
    requestId: "req-xlsx-1",
    ...overrides,
  };
}

const VALID_SPEC = {
  template: "TABULAR_LISTING",
  title: "Top Purchases — November 2026",
  subtitle: "Vendor summary",
  dataRef: { resultSetId: "rs_1" },
  columns: [
    { key: "vendorName", header: "Vendor Name", format: "text", align: "left", width: 35 },
    { key: "orderDate", header: "Order Date", format: "date", align: "center", width: 20 },
    { key: "qty", header: "Units Purchased", format: "qty", align: "right", width: 20, unitKey: "uom" },
    { key: "amount", header: "Amount", format: "inr0", align: "right", width: 25 },
  ],
  highlight: [{ when: { col: "amount", op: "gt", value: 100000 }, style: "warn" }],
  totals: [{ col: "amount", agg: "sum" }],
  notes: ["Generated for Excel export test."],
};

const RESULT_SETS = {
  rs_1: {
    rows: [
      { vendorName: "Bihar Refractories", orderDate: "2026-11-05T00:00:00Z", qty: 120, uom: "MT", amount: 250000 },
      { vendorName: "=HYPERLINK(\"http://evil\",\"Click\")", orderDate: "2026-11-12T00:00:00Z", qty: 40, uom: "MT", amount: 45000 },
    ],
  },
};

describe("renderExcelReport — TABULAR_LISTING end to end", () => {
  test("produces a valid XLSX workbook with headers, rows, totals, and formula sanitization", async () => {
    const buf = await renderExcelReport(VALID_SPEC, RESULT_SETS, baseCtx());
    // XLSX files are ZIP archives starting with PK\x03\x04
    expect(buf.subarray(0, 2).toString("latin1")).toBe("PK");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Report");
    expect(ws).toBeDefined();

    // Row 2 is title, Row 8 is header, Row 9 & 10 are data
    expect(ws!.getRow(2).getCell(1).value).toBe("Top Purchases — November 2026");
    expect(ws!.getRow(8).getCell(1).value).toBe("Vendor Name");
    expect(ws!.getRow(8).getCell(4).value).toBe("Amount");

    expect(ws!.getRow(9).getCell(1).value).toBe("Bihar Refractories");
    expect(ws!.getRow(9).getCell(3).value).toBe("120 MT");
    expect(ws!.getRow(9).getCell(4).value).toBe(250000);

    // Formula-like text is prefixed with an apostrophe to prevent Excel formula injection
    expect(ws!.getRow(10).getCell(1).value).toBe("'=HYPERLINK(\"http://evil\",\"Click\")");

    // Totals row (row 11)
    expect(ws!.getRow(11).getCell(1).value).toBe("TOTALS");
    expect(ws!.getRow(11).getCell(4).value).toBe("SUM: 2,95,000");
  });

  test("handles empty rows gracefully without throwing", async () => {
    const buf = await renderExcelReport(
      VALID_SPEC,
      { rs_1: { rows: [] } },
      baseCtx({ rowCount: 0 })
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Report")!;
    expect(ws.getRow(9).getCell(1).value).toBe("No matching records found for the selected criteria.");
  });

  test("rejects invalid spec or missing resultSetId", async () => {
    await expect(renderExcelReport({ ...VALID_SPEC, columns: [] }, RESULT_SETS, baseCtx())).rejects.toThrow(
      InvalidReportSpecError
    );
    await expect(
      renderExcelReport({ ...VALID_SPEC, dataRef: { resultSetId: "rs_99" } }, RESULT_SETS, baseCtx())
    ).rejects.toThrow(UnknownResultSetError);
  });
});
