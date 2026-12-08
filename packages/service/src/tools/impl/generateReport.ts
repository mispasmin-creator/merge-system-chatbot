/**
 * generate_report — renders PDF, Excel (.xlsx), or both from THIS TURN's
 * already-fetched tool results (never re-queries, never invents rows).
 * Stores each file as a ReportArtifact in the chat DB with a 7-day expiry
 * and returns structured download URLs + filenames.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { InvalidReportSpecError, UnknownResultSetError } from "report-kit";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";
import type { ToolContext } from "../execute.js";
import {
  extractRowsFromToolResult,
  generateAndStoreReports,
  type ReportFormat,
} from "../../reports/artifacts.js";

export const ColumnArgSchema = z.object({
  key: z.string(),
  header: z.string().max(60),
  format: z.enum(["text", "int", "inr0", "inr2", "inrCompact", "qty", "pct", "date", "datetime", "days", "bool"]),
  align: defaultedNullable(z.enum(["left", "right", "center"]), "left"),
  width: defaultedNullable(z.number().min(1).max(100), 10),
  unitKey: optionalNullable(z.string()),
});

export const HighlightArgSchema = z.object({
  col: z.string(),
  op: z.enum(["eq", "ne", "gt", "gte", "lt", "lte", "empty", "notEmpty"]),
  value: optionalNullable(z.union([z.string(), z.number()])),
  colRef: optionalNullable(z.string()),
  style: z.enum(["good", "warn", "bad", "emphasis", "muted"]),
});

export const TotalArgSchema = z.object({
  col: z.string(),
  agg: z.enum(["sum", "avg", "count"]),
});

export const BaseReportArgsShape = {
  title: z.string().max(90),
  subtitle: optionalNullable(z.string().max(140)),
  resultSetId: z.string().regex(/^rs_\d+$/, "Must be a resultSetId from a tool call earlier THIS turn, e.g. 'rs_1'."),
  columns: z.array(ColumnArgSchema).min(1).max(18),
  highlight: optionalNullable(z.array(HighlightArgSchema).max(10)),
  totals: optionalNullable(z.array(TotalArgSchema).max(6)),
  notes: optionalNullable(z.array(z.string().max(200)).max(3)),
  /**
   * "table" = plain data table (what "give me an Excel sheet / table" means).
   * "report" = adds backend-computed statistics + bar chart + pie chart (PDF) or a
   * Summary sheet (Excel). Use "report" only when the user asks for a REPORT / analysis / charts.
   */
  style: defaultedNullable(z.enum(["table", "report"]), "table"),
  /** Report mode only: column key used as the chart label (e.g. vendorName). Optional. */
  labelKey: optionalNullable(z.string()),
  /** Report mode only: numeric column key used for the statistics and charts (e.g. qty). Optional. */
  valueKey: optionalNullable(z.string()),
};

const ArgsSchema = z
  .object({
    ...BaseReportArgsShape,
    format: defaultedNullable(z.enum(["pdf", "xlsx", "both"]), "pdf"),
  })
  .strict();

export type BaseReportArgs = z.infer<z.ZodObject<typeof BaseReportArgsShape>>;

export async function runReportGeneration(
  args: BaseReportArgs,
  formats: ReportFormat[],
  ctx: ToolContext
) {
  const resultSet = ctx.resultSets.get(args.resultSetId);
  if (!resultSet) {
    const available = [...ctx.resultSets.keys()];
    return {
      error:
        `resultSetId "${args.resultSetId}" was not found among this turn's tool results. ` +
        (available.length > 0
          ? `Currently available result sets: ${available.join(", ")}. Use the MOST RECENT one from the tool call whose data you actually want to report on.`
          : "No tool has returned data yet this turn — call a data tool (e.g. list_entities) first."),
      rowCount: 0,
      truncated: false,
    };
  }

  const rows = extractRowsFromToolResult(resultSet);
  if (!rows) {
    return {
      error: `resultSetId "${args.resultSetId}" does not contain a row list this report format can use.`,
      rowCount: 0,
      truncated: false,
    };
  }

  if (rows.length === 0) {
    return {
      error: "No matching records were found for that query (0 rows), so no report file was created.",
      rowCount: 0,
      truncated: false,
    };
  }

  try {
    const out = await generateAndStoreReports({
      specInput: {
        template: "TABULAR_LISTING",
        title: args.title,
        subtitle: args.subtitle,
        dataRef: { resultSetId: args.resultSetId },
        columns: args.columns,
        highlight: args.highlight,
        totals: args.totals,
        notes: args.notes,
        report: args.style === "report" ? { labelKey: args.labelKey, valueKey: args.valueKey } : undefined,
      },
      rows,
      formats,
      ctx,
      sourceToolName: ctx.resultSetSources?.get(args.resultSetId),
    });

    // Preserve top-level artifactId/format/downloadUrl for single-file callers while
    // always returning the full `artifacts` list for single or multi-format requests.
    const primary = out.artifacts[0]!;
    return {
      artifactId: primary.artifactId,
      filename: primary.filename,
      format: out.artifacts.length > 1 ? "both" : primary.format,
      downloadUrl: primary.downloadUrl,
      title: args.title,
      rowCount: out.rowCount,
      sizeBytes: primary.sizeBytes,
      truncated: false,
      artifacts: out.artifacts,
    };
  } catch (err) {
    if (err instanceof InvalidReportSpecError) {
      return { error: `Report spec was invalid: ${JSON.stringify(err.issues)}`, rowCount: 0, truncated: false };
    }
    if (err instanceof UnknownResultSetError) {
      return { error: err.message, rowCount: 0, truncated: false };
    }
    throw err;
  }
}

registerTool({
  name: "generate_report",
  description:
    "Generates a downloadable PDF, Excel (.xlsx), or both reports from data already fetched by " +
    "other tools THIS TURN. Call a data tool first (e.g. list_entities, pending_items, top_n) " +
    "and pass its resultSetId (e.g. 'rs_1'). Set format to 'xlsx' for Excel, 'pdf' for PDF, or " +
    "'both' when the user asks for both formats. Never invent rows, filenames, or URLs.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const formats: ReportFormat[] =
      args.format === "both" ? ["pdf", "xlsx"] : [args.format];
    return runReportGeneration(args, formats, ctx);
  },
});
