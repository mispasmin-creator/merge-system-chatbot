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
import type { RenderContext } from "./chrome/MetadataBlock.js";

export type { ReportSpecType, RenderContext };
export { ReportSpec } from "./spec/schema.js";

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

/**
 * Validates `rawSpec` (the model's tool-call arguments), resolves its
 * dataRef against `resultSets` (NEVER against inline rows — see the module
 * doc comment on spec/schema.ts), and renders. Callers wanting the "repair
 * once, then degrade to TABULAR_LISTING" behavior described in CLAUDE.md
 * should catch InvalidReportSpecError and retry with a corrected/simplified
 * spec themselves — this function does exactly one validate-and-render pass.
 */
export async function renderReport(
  rawSpec: unknown,
  resultSets: Record<string, ResultSet>,
  ctx: RenderContext
): Promise<Buffer> {
  const parsed = ReportSpec.safeParse(rawSpec);
  if (!parsed.success) {
    throw new InvalidReportSpecError(parsed.error.issues);
  }
  const spec = parsed.data;

  ensureFontsRegistered();

  const resultSet = resultSets[spec.dataRef.resultSetId];
  if (!resultSet) {
    throw new UnknownResultSetError(spec.dataRef.resultSetId);
  }

  const doc = buildDocument(spec, resultSet.rows, ctx);
  return renderToBuffer(doc);
}

function buildDocument(spec: ReportSpecType, rows: Array<Record<string, unknown>>, ctx: RenderContext) {
  switch (spec.template) {
    case "TABULAR_LISTING":
      return TabularListingDoc({ spec, rows, ctx });
    // BOTTLENECK_QUEUE, KPI_SUMMARY, ENTITY_DETAIL, PERIOD_COMPARISON follow
    // the same shape as TABULAR_LISTING and are the next archetypes to add —
    // each is its own file under templates/, registered here.
    default:
      throw new InvalidReportSpecError(`Template "${spec.template}" is not yet implemented.`);
  }
}
