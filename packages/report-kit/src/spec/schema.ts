/**
 * THE MODEL↔RENDERER CONTRACT (CLAUDE.md §"PDF reports"). The model emits a
 * spec, NEVER a layout and NEVER the data:
 *   - Layout: no free-form styling field, no HTML, no point widths, no colours.
 *     `format` is a closed enum the renderer owns; `width` is a relative
 *     weight (1-100), not points; page geometry is DERIVED from column count,
 *     never chosen by the model.
 *   - Data: `dataRef` points at a `resultSetId` from THIS turn's tool-call
 *     scratch store (see tools/execute.ts's ctx.resultSets) — never inline
 *     rows. A report therefore cannot contain a fabricated figure; every
 *     number in it traces back to an actual tool call this turn, which is
 *     the same guarantee guard/grounding.ts enforces for prose answers.
 *
 * Five archetypes cover every existing export in the app (the three jsPDF
 * dumps → TABULAR_LISTING; the PO PDFs → ENTITY_DETAIL; the dashboards →
 * KPI_SUMMARY) while staying small enough to describe in one tool schema.
 */
import { z } from "zod";

export const ColumnFormat = z.enum([
  "text", "int", "inr0", "inr2", "inrCompact", "qty", "pct", "date", "datetime", "days", "bool",
]);

export const HighlightOp = z.enum(["eq", "ne", "gt", "gte", "lt", "lte", "between", "empty", "notEmpty"]);
export const HighlightStyle = z.enum(["good", "warn", "bad", "emphasis", "muted"]);

export const HighlightRule = z.object({
  when: z.object({
    col: z.string(),
    op: HighlightOp,
    value: z.union([z.string(), z.number()]).optional(),
    /** Compares against ANOTHER column's value instead of a literal — the actual-vs-expected
     * pattern in the app's own LabReport.jsx:358-401 (alumina vs poAlumina). */
    colRef: z.string().optional(),
  }),
  style: HighlightStyle,
});

export const ColumnSpec = z.object({
  key: z.string(),
  header: z.string().max(60),
  format: ColumnFormat,
  align: z.enum(["left", "right", "center"]).default("left"),
  /** Relative weight, 1-100 — the renderer normalizes and reflows. Never points. */
  width: z.number().min(1).max(100).default(10),
  /** For 'qty' format: the row's unit column key (e.g. render "120 MT" not "120"). */
  unitKey: z.string().optional(),
});

export const TotalSpec = z.object({
  col: z.string(),
  agg: z.enum(["sum", "avg", "count"]),
});

export const SortSpec = z.object({
  col: z.string(),
  dir: z.enum(["asc", "desc"]),
});

const DataRef = z.object({
  resultSetId: z.string().regex(/^rs_\d+$/, "Must reference a resultSetId from this turn's tool calls, e.g. 'rs_1'."),
});

const BaseFields = {
  title: z
    .string()
    .max(90)
    .transform((s) => s.replace(/[\r\n\t]/g, " ").trim()),
  subtitle: z.string().max(140).optional(),
  dataRef: DataRef,
  columns: z.array(ColumnSpec).min(1).max(18),
  highlight: z.array(HighlightRule).max(10).optional(),
  totals: z.array(TotalSpec).max(6).optional(),
  sort: z.array(SortSpec).max(3).optional(),
  notes: z.array(z.string().max(200)).max(3).optional(),
};

export const TabularListingSpec = z.object({
  template: z.literal("TABULAR_LISTING"),
  ...BaseFields,
  /**
   * "Report mode": adds a statistics summary + bar chart + pie chart (PDF) or a
   * Summary sheet (Excel) computed by the backend from the same rows. Keys are
   * optional hints; the renderer falls back to the first text / numeric column.
   */
  report: z
    .object({
      labelKey: z.string().optional(),
      valueKey: z.string().optional(),
    })
    .optional(),
});

export const BottleneckQueueSpec = z.object({
  template: z.literal("BOTTLENECK_QUEUE"),
  ...BaseFields,
  groupBy: z.object({ key: z.string(), label: z.string().max(40) }),
  ageing: z.object({
    key: z.string(),
    label: z.string().max(40).default("Ageing"),
    bands: z
      .array(z.object({ lte: z.number().optional(), gt: z.number().optional(), style: HighlightStyle }))
      .max(5),
  }),
});

export const KpiSummarySpec = z.object({
  template: z.literal("KPI_SUMMARY"),
  title: BaseFields.title,
  subtitle: BaseFields.subtitle,
  dataRef: DataRef,
  tiles: z
    .array(
      z.object({
        label: z.string().max(40),
        valueKey: z.string(),
        format: ColumnFormat,
        deltaKey: z.string().optional(),
      })
    )
    .min(1)
    .max(8),
  chart: z
    .object({
      kind: z.enum(["barH", "barV", "line"]),
      categoryKey: z.string(),
      valueKey: z.string(),
    })
    .optional(),
  supportingColumns: z.array(ColumnSpec).max(18).optional(),
  notes: BaseFields.notes,
});

export const EntityDetailSpec = z.object({
  template: z.literal("ENTITY_DETAIL"),
  title: BaseFields.title,
  subtitle: BaseFields.subtitle,
  dataRef: DataRef,
  sections: z
    .array(
      z.object({
        label: z.string().max(40),
        fields: z.array(z.object({ key: z.string(), label: z.string().max(40), format: ColumnFormat })).max(20),
      })
    )
    .min(1)
    .max(6),
  lineItemsColumns: z.array(ColumnSpec).max(18).optional(),
  showAmountInWords: z.boolean().default(false),
  timeline: z.array(z.object({ key: z.string(), label: z.string().max(40) })).max(20).optional(),
  notes: BaseFields.notes,
});

export const PeriodComparisonSpec = z.object({
  template: z.literal("PERIOD_COMPARISON"),
  title: BaseFields.title,
  subtitle: BaseFields.subtitle,
  dataRef: DataRef,
  dimensionColumn: ColumnSpec,
  periodAColumn: ColumnSpec,
  periodBColumn: ColumnSpec,
  periodALabel: z.string().max(30),
  periodBLabel: z.string().max(30),
  notes: BaseFields.notes,
});

export const ReportSpec = z.discriminatedUnion("template", [
  TabularListingSpec,
  BottleneckQueueSpec,
  KpiSummarySpec,
  EntityDetailSpec,
  PeriodComparisonSpec,
]);

export type ReportSpecType = z.infer<typeof ReportSpec>;
export type ColumnSpecType = z.infer<typeof ColumnSpec>;
