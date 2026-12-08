import { renderReport, renderExcelReport, type RenderContext, type ReportFormat } from "report-kit";
import type { ToolContext } from "../tools/execute.js";
import type { Scope } from "../scope/resolveScope.js";

export type { ReportFormat };

export interface ReportArtifactMeta {
  artifactId: string;
  title: string;
  filename: string;
  format: ReportFormat;
  mimeType: string;
  downloadUrl: string;
  rowCount: number;
  sizeBytes: number;
  expiresAt: string;
}

export interface ReportSpecInput {
  template: "TABULAR_LISTING";
  title: string;
  subtitle?: string | null;
  dataRef: { resultSetId: string };
  columns: Array<{
    key: string;
    header: string;
    format: "text" | "int" | "inr0" | "inr2" | "inrCompact" | "qty" | "pct" | "date" | "datetime" | "days" | "bool";
    align: "left" | "right" | "center";
    width: number;
    unitKey?: string | null;
  }>;
  highlight?: Array<{
    col: string;
    op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "empty" | "notEmpty";
    value?: string | number | null;
    colRef?: string | null;
    style: "good" | "warn" | "bad" | "emphasis" | "muted";
  }> | null;
  totals?: Array<{
    col: string;
    agg: "sum" | "avg" | "count";
  }> | null;
  notes?: string[] | null;
  /** Report mode (statistics + charts). Absent/null = plain table. */
  report?: { labelKey?: string | null; valueKey?: string | null } | null;
}

const REPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PERSISTED_ROWS = 5000;
const ARTIFACT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function isValidArtifactId(id: string): boolean {
  return ARTIFACT_ID_RE.test(id);
}

export function mimeTypeForFormat(format: ReportFormat): string {
  return format === "xlsx"
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "application/pdf";
}

export function routeSegmentForFormat(format: ReportFormat): "pdf" | "excel" {
  return format === "xlsx" ? "excel" : "pdf";
}

export function parseRouteFormatParam(param: string): ReportFormat | null {
  const norm = param.trim().toLowerCase();
  if (norm === "pdf") return "pdf";
  if (norm === "excel" || norm === "xlsx") return "xlsx";
  return null;
}

export function buildSafeFilename(title: string, format: ReportFormat): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const base = slug || "erp-report";
  return `${base}.${format}`;
}

export function buildReportDownloadUrl(artifactId: string, format: ReportFormat): string {
  return `/v1/reports/${artifactId}/${routeSegmentForFormat(format)}`;
}

export function isFirmScopeAuthorized(firmScopeJson: string | null | undefined, scope: Scope): boolean {
  if (scope.firms.size >= 9) return true;
  if (!firmScopeJson) return false;
  try {
    const required = JSON.parse(firmScopeJson) as unknown;
    if (!Array.isArray(required) || required.length === 0) return false;
    return required.every((f) => typeof f === "string" && scope.firms.has(f as never));
  } catch {
    return false;
  }
}

export function extractRowsFromToolResult(result: unknown): Array<Record<string, unknown>> | null {
  if (typeof result !== "object" || result === null) return null;
  const obj = result as Record<string, unknown>;
  for (const key of ["items", "rankings", "groups", "rows"]) {
    if (Array.isArray(obj[key])) return obj[key] as Array<Record<string, unknown>>;
  }
  return null;
}

export function toReportKitSpec(input: ReportSpecInput) {
  return {
    template: "TABULAR_LISTING" as const,
    title: input.title,
    subtitle: input.subtitle ?? undefined,
    dataRef: input.dataRef,
    columns: input.columns.map((c) => ({
      ...c,
      unitKey: c.unitKey ?? undefined,
    })),
    highlight: input.highlight?.map((h) => ({
      when: {
        col: h.col,
        op: h.op,
        value: h.value ?? undefined,
        colRef: h.colRef ?? undefined,
      },
      style: h.style,
    })),
    totals: input.totals ?? undefined,
    notes: input.notes ?? undefined,
    report: input.report
      ? { labelKey: input.report.labelKey ?? undefined, valueKey: input.report.valueKey ?? undefined }
      : undefined,
  };
}

async function persistResultSetIfSupported(
  ctx: ToolContext,
  toolName: string,
  rows: Array<Record<string, unknown>>
): Promise<string | null> {
  if (!ctx.conversationId || !ctx.chat?.conversationResultSet?.create) return null;
  try {
    const capped = rows.slice(0, MAX_PERSISTED_ROWS);
    const saved = await ctx.chat.conversationResultSet.create({
      data: {
        conversationId: ctx.conversationId,
        loginId: ctx.scope.loginId,
        toolName,
        rowsJson: JSON.stringify(capped),
        firmScopeJson: JSON.stringify([...ctx.scope.firms]),
        expiresAt: new Date(Date.now() + REPORT_TTL_MS),
      },
    });
    return saved.id;
  } catch {
    // Non-fatal if persistence is unavailable (e.g., mocked chat DB in tests)
    return null;
  }
}

export function recordGeneratedArtifact(ctx: ToolContext, meta: ReportArtifactMeta): void {
  if (!ctx.generatedArtifacts) ctx.generatedArtifacts = [];
  if (!ctx.generatedArtifacts.some((a) => a.artifactId === meta.artifactId)) {
    ctx.generatedArtifacts.push(meta);
  }
}

export async function generateAndStoreReports(params: {
  specInput: ReportSpecInput;
  rows: Array<Record<string, unknown>>;
  formats: ReportFormat[];
  ctx: ToolContext;
  sourceToolName?: string;
  existingResultSetRefId?: string | null;
}): Promise<{ artifacts: ReportArtifactMeta[]; rowCount: number; truncated: false }> {
  const { specInput, rows, formats, ctx } = params;
  const rawSpec = toReportKitSpec(specInput);
  const renderCtx: RenderContext = {
    username: ctx.scope.username,
    firmScope: ctx.scope.firms.size >= 9 ? ["All Firms"] : [...ctx.scope.firms],
    generatedAt: new Date(),
    filters: [],
    rowCount: rows.length,
    rowsSuppressed: 0,
    reportId: `RPT-${ctx.requestId}`,
    requestId: ctx.requestId,
  };

  const resultSetRefId =
    params.existingResultSetRefId ??
    (await persistResultSetIfSupported(ctx, params.sourceToolName ?? "unknown", rows));

  const firmScopeJson = JSON.stringify([...ctx.scope.firms]);
  const specJson = JSON.stringify(specInput);
  const expiresAtDate = new Date(Date.now() + REPORT_TTL_MS);

  const artifacts: ReportArtifactMeta[] = [];

  for (const format of formats) {
    const resultSets = { [specInput.dataRef.resultSetId]: { rows } };
    const buffer =
      format === "xlsx"
        ? await renderExcelReport(rawSpec, resultSets, renderCtx)
        : await renderReport(rawSpec, resultSets, renderCtx);

    const filename = buildSafeFilename(specInput.title, format);
    const mimeType = mimeTypeForFormat(format);

    const created = await ctx.chat.reportArtifact.create({
      data: {
        loginId: ctx.scope.loginId,
        conversationId: ctx.conversationId ?? null,
        archetype: "TABULAR_LISTING",
        title: specInput.title,
        filename,
        format,
        mimeType,
        rowCount: rows.length,
        firmScopeJson,
        specJson,
        resultSetRefId,
        payload: buffer,
        expiresAt: expiresAtDate,
      },
    });

    const meta: ReportArtifactMeta = {
      artifactId: created.id,
      title: specInput.title,
      filename,
      format,
      mimeType,
      downloadUrl: buildReportDownloadUrl(created.id, format),
      rowCount: rows.length,
      sizeBytes: buffer.length,
      expiresAt: expiresAtDate.toISOString(),
    };

    artifacts.push(meta);
    recordGeneratedArtifact(ctx, meta);
  }

  return {
    artifacts,
    rowCount: rows.length,
    truncated: false,
  };
}
