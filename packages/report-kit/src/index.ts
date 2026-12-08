/**
 * Pure entry point: renderReport(spec, resultSets, ctx) -> Buffer. No HTTP,
 * no DB — the caller (the service's generate_report tool) is responsible for
 * everything except turning a validated spec + already-fetched rows into
 * PDF bytes. This is what makes report-kit unit-testable without a database
 * or a running server (see tests/golden/*.test.tsx's fixture-spec approach).
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { ReportSpec, type ReportSpecType } from "./spec/schema.js";
import { ensureFontsRegistered } from "./chrome/theme.js";
import { TabularListingDoc } from "./templates/TabularListing.js";
import { renderTabularExcel } from "./templates/TabularExcel.js";
import type { RenderContext } from "./chrome/MetadataBlock.js";
import { flattenRows } from "./primitives/flatten.js";

export { flattenRows } from "./primitives/flatten.js";
export { computeAnalytics } from "./primitives/analytics.js";

export type { ReportSpecType, RenderContext };
export { ReportSpec } from "./spec/schema.js";
export type ReportFormat = "pdf" | "xlsx";

export interface ResultSet {
  rows: Array<Record<string, unknown>>;
}

export class InvalidReportSpecError extends Error {
  constructor(public readonly issues: unknown) {
    super("Report spec failed validation.");
    this.name = "InvalidReportSpecError";
  }
}

export class UnknownResultSetError extends Error {
  constructor(resultSetId: string) {
    super(`Report spec references resultSetId "${resultSetId}", which was not found in this turn's tool results.`);
    this.name = "UnknownResultSetError";
  }
}

function validateAndResolve(rawSpec: unknown, resultSets: Record<string, ResultSet>) {
  const parsed = ReportSpec.safeParse(rawSpec);
  if (!parsed.success) {
    throw new InvalidReportSpecError(parsed.error.issues);
  }
  const spec = parsed.data;
  const resultSet = resultSets[spec.dataRef.resultSetId];
  if (!resultSet) {
    throw new UnknownResultSetError(spec.dataRef.resultSetId);
  }
  if (spec.template !== "TABULAR_LISTING") {
    throw new InvalidReportSpecError(`Template "${spec.template}" is not yet implemented.`);
  }
  // Aggregate tools return nested groupBy rows ({_sum:{qty}}); flatten so column keys resolve.
  return { spec, rows: flattenRows(resultSet.rows) };
}

/**
 * Validates `rawSpec` (the model's tool-call arguments), resolves its
 * dataRef against `resultSets` (NEVER against inline rows — see the module
 * doc comment on spec/schema.ts), and renders a PDF buffer.
 */
export async function renderReport(
  rawSpec: unknown,
  resultSets: Record<string, ResultSet>,
  ctx: RenderContext
): Promise<Buffer> {
  const { spec, rows } = validateAndResolve(rawSpec, resultSets);
  ensureFontsRegistered();
  const doc = TabularListingDoc({ spec, rows, ctx });
  return renderToBuffer(doc);
}

/**
 * Validates `rawSpec`, resolves its dataRef against `resultSets`, and renders
 * an Excel (.xlsx) workbook buffer using ExcelJS.
 */
export async function renderExcelReport(
  rawSpec: unknown,
  resultSets: Record<string, ResultSet>,
  ctx: RenderContext
): Promise<Buffer> {
  const { spec, rows } = validateAndResolve(rawSpec, resultSets);
  return renderTabularExcel(spec, rows, ctx);
}
