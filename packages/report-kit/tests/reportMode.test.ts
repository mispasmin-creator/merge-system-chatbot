import { describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { renderReport, renderExcelReport, flattenRows, computeAnalytics } from "../src/index.js";

const ctx = {
  username: "tester",
  firmScope: ["Firm A"],
  generatedAt: new Date("2026-12-08T10:00:00Z"),
  filters: [],
  rowCount: 4,
  rowsSuppressed: 0,
  reportId: "RPT-T1",
  requestId: "req-t1",
};

// Exactly the shape top_n returns (Prisma groupBy): nested _sum.
const topNRows = [
  { vendorName: "Bihar Refractories", _sum: { qty: 275520 } },
  { vendorName: "AARYANSH POLYMERS PRIVATE LIMITED", _sum: { qty: 15950 } },
  { vendorName: "T P I Industries Pvt Ltd", _sum: { qty: 8000 } },
  { vendorName: "=cmd|' /C calc'!A0", _sum: { qty: 1000 } },
];

const columns = (valueKey: string) => [
  { key: "vendorName", header: "Vendor", format: "text", align: "left", width: 30 },
  { key: valueKey, header: "Quantity", format: "qty", align: "right", width: 15 },
];

const spec = (valueKey: string, extra: Record<string, unknown> = {}) => ({
  template: "TABULAR_LISTING",
  title: "Top Vendors Nov 2026",
  dataRef: { resultSetId: "rs_1" },
  columns: columns(valueKey),
  totals: [{ col: valueKey, agg: "sum" }],
  ...extra,
});

describe("flattenRows", () => {
  test("exposes nested leaves as dotted path and bare name", () => {
    const [r] = flattenRows([{ vendorName: "X", _sum: { qty: 5 } }]);
    expect(r!["_sum.qty"]).toBe(5);
    expect(r!["qty"]).toBe(5);
    expect(r!["vendorName"]).toBe("X");
  });
  test("does not overwrite an existing top-level key", () => {
    const [r] = flattenRows([{ qty: 1, _sum: { qty: 9 } }]);
    expect(r!["qty"]).toBe(1);
    expect(r!["_sum.qty"]).toBe(9);
  });
  test("keeps Dates and arrays intact", () => {
    const d = new Date();
    const [r] = flattenRows([{ d, a: [1, 2] }]);
    expect(r!["d"]).toBe(d);
    expect(r!["a"]).toEqual([1, 2]);
  });
});

describe("computeAnalytics", () => {
  test("computes deterministic stats and excludes missing values", () => {
    const cols = columns("qty") as never;
    const a = computeAnalytics(flattenRows([...topNRows, { vendorName: "No qty", _sum: { qty: null } }]), cols)!;
    expect(a.count).toBe(4);
    expect(a.skipped).toBe(1);
    expect(a.total).toBe(300470);
    expect(a.highest.label).toBe("Bihar Refractories");
    expect(a.lowest.value).toBe(1000);
    expect(a.topSharePct).toBe(91.7);
  });
  test("returns null when there is no numeric column", () => {
    const cols = [{ key: "v", header: "V", format: "text", align: "left", width: 10 }] as never;
    expect(computeAnalytics([{ v: "a" }], cols)).toBeNull();
  });
  test("zero total gives null shares, not NaN/Infinity", () => {
    const a = computeAnalytics([{ vendorName: "a", qty: 0 }], columns("qty") as never)!;
    expect(a.topSharePct).toBeNull();
  });
});

describe("nested top_n rows render correctly", () => {
  test("Excel: dotted key `_sum.qty` is resolved (not blank) and totals are right", async () => {
    const buf = await renderExcelReport(spec("_sum.qty"), { rs_1: { rows: topNRows } }, ctx);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Report")!;
    expect(ws.getRow(9).getCell(2).value).toBe(275520);
    const totals = JSON.stringify(ws.getRow(13).values);
    expect(totals).toContain("3,00,470"); // en-IN grouping
    expect(ws.autoFilter).toBeTruthy();
    // formula-injection payload from "ERP data" is neutralised
    expect(String(ws.getRow(12).getCell(1).value).startsWith("'")).toBe(true);
  });
  test("Excel: bare key `qty` also works", async () => {
    const buf = await renderExcelReport(spec("qty"), { rs_1: { rows: topNRows } }, ctx);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.getWorksheet("Report")!.getRow(9).getCell(2).value).toBe(275520);
  });
});

describe("report mode", () => {
  test("Excel gets a Summary sheet first, table mode does not", async () => {
    const rep = await renderExcelReport(spec("qty", { report: {} }), { rs_1: { rows: topNRows } }, ctx);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(rep as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Report"]);
    const rows = JSON.stringify(wb.getWorksheet("Summary")!.getSheetValues());
    expect(rows).toContain("300470");

    const tbl = await renderExcelReport(spec("qty"), { rs_1: { rows: topNRows } }, ctx);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(tbl as unknown as ArrayBuffer);
    expect(wb2.worksheets.map((w) => w.name)).toEqual(["Report"]);
  });

  test("Summary sheet lists every record by name, with clean number formats", async () => {
    const rep = await renderExcelReport(spec("qty", { report: {} }), { rs_1: { rows: topNRows } }, ctx);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(rep as unknown as ArrayBuffer);
    const s = wb.getWorksheet("Summary")!;
    const text = JSON.stringify(s.getSheetValues());
    expect(text).toContain("1. Bihar Refractories");
    expect(text).toContain("2. AARYANSH POLYMERS PRIVATE LIMITED");
    expect(text).toContain("3. T P I Industries Pvt Ltd");
    // 4 ranked names present (the 4th is the formula-injection payload, neutralised)
    expect(text).toContain("4. '=cmd");
    // no duplicated "Total Total", and no "#,##0.##" format (renders a trailing dot)
    expect(text).not.toContain("Total Total");
    s.eachRow((row) => row.eachCell((c) => expect(c.numFmt).not.toBe("#,##0.##")));
    wb.getWorksheet("Report")!.eachRow((row) => row.eachCell((c) => expect(c.numFmt).not.toBe("#,##0.##")));
  });

  test("a header already starting with 'Total' is not prefixed again", async () => {
    const cols = [
      { key: "partyName", header: "Party", format: "text", align: "left", width: 30 },
      { key: "v", header: "Total PO Value", format: "inr0", align: "right", width: 15 },
    ];
    const rep = await renderExcelReport(
      { template: "TABULAR_LISTING", title: "Parties", dataRef: { resultSetId: "rs_1" }, columns: cols, report: {} },
      { rs_1: { rows: [{ partyName: "A", v: 100 }, { partyName: "B", v: 50 }] } },
      ctx
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(rep as unknown as ArrayBuffer);
    const text = JSON.stringify(wb.getWorksheet("Summary")!.getSheetValues());
    expect(text).toContain("Total PO Value");
    expect(text).not.toContain("Total Total");
  });

  test("PDF header is just 'Report' — no company name or e-mail", async () => {
    const buf = await renderReport(spec("qty", { report: {} }), { rs_1: { rows: topNRows } }, ctx);
    const raw = buf.toString("latin1");
    expect(raw).not.toContain("pasmin.com");
    expect(raw).not.toContain("Pasmin Group");
  });

  test("PDF report with charts renders a valid, larger PDF than the table-only one", async () => {
    const withCharts = await renderReport(spec("qty", { report: { labelKey: "vendorName", valueKey: "qty" } }), { rs_1: { rows: topNRows } }, ctx);
    const plain = await renderReport(spec("qty"), { rs_1: { rows: topNRows } }, ctx);
    expect(withCharts.subarray(0, 5).toString()).toBe("%PDF-");
    expect(withCharts.length).toBeGreaterThan(plain.length);
  });

  test("PDF report mode survives a single row, zero values and no numeric column", async () => {
    await renderReport(spec("qty", { report: {} }), { rs_1: { rows: [{ vendorName: "Only", qty: 5 }] } }, ctx);
    await renderReport(spec("qty", { report: {} }), { rs_1: { rows: [{ vendorName: "Z", qty: 0 }, { vendorName: "Y", qty: 0 }] } }, ctx);
    const textOnly = { ...spec("vendorName", { report: {} }), columns: [columns("qty")[0]], totals: undefined };
    const buf = await renderReport(textOnly, { rs_1: { rows: [{ vendorName: "A" }] } }, ctx);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("PDF report with 12 vendors (pie groups the tail into Others)", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ vendorName: `Vendor ${i + 1}`, qty: (12 - i) * 100 }));
    const buf = await renderReport(spec("qty", { report: {}, totals: undefined }), { rs_1: { rows: many } }, { ...ctx, rowCount: 12 });
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
