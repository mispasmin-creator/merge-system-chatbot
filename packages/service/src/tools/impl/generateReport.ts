/**
 * generate_report — renders a report from THIS TURN's already-fetched tool
 * results (never re-queries, never invents rows — see report-kit's
 * spec/schema.ts doc comment). Stores the PDF as a ReportArtifact in the
 * chat DB with a 7-day expiry.
 *
 * The args schema below is a DELIBERATELY REBUILT, OpenAI-safe mirror of
 * report-kit's real TabularListingSpec (minus `template` and `dataRef`,
 * which this tool fixes/derives itself) rather than report-kit's schema
 * reused directly or a loose z.record. Two real constraints forced this:
 *
 *   1. OpenAI's strict function-calling schema validator rejects some valid
 *      JSON Schema shapes. Confirmed live: an earlier draft using
 *      `z.record(z.union([...]))` for a free-form filters object produced a
 *      `not` keyword deep in the compiled schema and OpenAI 400'd the ENTIRE
 *      request with "Unsupported keywords ('not',)" — not a validation
 *      warning, a hard failure that took down every tool call in that turn.
 *      report-kit's schema.ts uses z.record nowhere, but z.discriminatedUnion
 *      (used for ReportSpec itself) has the same category of incompatibility
 *      with OpenAI's schema subset, so the union isn't reused directly either.
 *   2. Only TABULAR_LISTING is implemented in report-kit's renderer so far
 *      (see report-kit/src/index.ts's buildDocument switch) — exposing the
 *      other four template names here before they're implemented would let
 *      the model pick a template that always fails.
 *
 * As more archetypes are implemented in report-kit, add their arg shapes
 * here the same way — one more discriminated case, not a generic passthrough.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { renderReport, InvalidReportSpecError, UnknownResultSetError, type RenderContext } from "report-kit";
import { optionalNullable, defaultedNullable } from "../openAiSafeTypes.js";

const ColumnArgSchema = z.object({
  key: z.string(),
  header: z.string().max(60),
  format: z.enum(["text", "int", "inr0", "inr2", "inrCompact", "qty", "pct", "date", "datetime", "days", "bool"]),
  align: defaultedNullable(z.enum(["left", "right", "center"]), "left"),
  width: defaultedNullable(z.number().min(1).max(100), 10),
  unitKey: optionalNullable(z.string()),
});

const HighlightArgSchema = z.object({
  col: z.string(),
  op: z.enum(["eq", "ne", "gt", "gte", "lt", "lte", "empty", "notEmpty"]),
  value: optionalNullable(z.union([z.string(), z.number()])),
  colRef: optionalNullable(z.string()),
  style: z.enum(["good", "warn", "bad", "emphasis", "muted"]),
});

const TotalArgSchema = z.object({
  col: z.string(),
  agg: z.enum(["sum", "avg", "count"]),
});

const ArgsSchema = z
  .object({
    title: z.string().max(90),
    subtitle: optionalNullable(z.string().max(140)),
    resultSetId: z.string().regex(/^rs_\d+$/, "Must be a resultSetId from a tool call earlier THIS turn, e.g. 'rs_1'."),
    columns: z.array(ColumnArgSchema).min(1).max(18),
    highlight: optionalNullable(z.array(HighlightArgSchema).max(10)),
    totals: optionalNullable(z.array(TotalArgSchema).max(6)),
    notes: optionalNullable(z.array(z.string().max(200)).max(3)),
  })
  .strict();

registerTool({
  name: "generate_report",
  description:
    "Generates a professional PDF report (tabular listing) from data already fetched by " +
    "other tools THIS TURN. Call a data tool first (e.g. list_entities, pending_items, top_n) " +
    "and reference its result via resultSetId (e.g. 'rs_2') — use the id from the MOST RECENT " +
    "relevant tool call, not an earlier one in the same turn. Never invent rows — the renderer " +
    "only accepts data actually returned by a tool this turn.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const resultSet = ctx.resultSets.get(args.resultSetId);
    if (!resultSet) {
      // Live-tested failure mode: the model can reference a STALE resultSetId
      // (e.g. from an earlier, since-superseded call in the same turn) rather
      // than the most recent one. Rather than a bare error, name every
      // CURRENTLY valid id so the model can self-correct within this same
      // turn instead of guessing again or giving up.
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
      return { error: `resultSetId "${args.resultSetId}" does not contain a row list this report format can use.`, rowCount: 0, truncated: false };
    }

    const rawSpec = {
      template: "TABULAR_LISTING" as const,
      title: args.title,
      subtitle: args.subtitle,
      dataRef: { resultSetId: args.resultSetId },
      columns: args.columns,
      highlight: args.highlight,
      totals: args.totals,
      notes: args.notes,
    };

    const renderCtx: RenderContext = {
      username: ctx.scope.username,
      firmScope: ctx.scope.firms.size === 9 ? ["All Firms"] : [...ctx.scope.firms],
      generatedAt: new Date(),
      filters: [],
      rowCount: rows.length,
      rowsSuppressed: 0,
      reportId: `RPT-${ctx.requestId}`,
      requestId: ctx.requestId,
    };

    try {
      const pdfBuffer = await renderReport(rawSpec, { [args.resultSetId]: { rows } }, renderCtx);

      const artifact = await ctx.chat.reportArtifact.create({
        data: {
          loginId: ctx.scope.loginId,
          archetype: "TABULAR_LISTING",
          title: args.title,
          format: "pdf",
          rowCount: rows.length,
          payload: pdfBuffer,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      return {
        artifactId: artifact.id,
        title: args.title,
        format: "pdf",
        rowCount: rows.length,
        sizeBytes: pdfBuffer.length,
        truncated: false,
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
  },
});

function extractRowsFromToolResult(result: unknown): Array<Record<string, unknown>> | null {
  if (typeof result !== "object" || result === null) return null;
  const obj = result as Record<string, unknown>;
  for (const key of ["items", "rankings", "groups", "rows"]) {
    if (Array.isArray(obj[key])) return obj[key] as Array<Record<string, unknown>>;
  }
  return null;
}
