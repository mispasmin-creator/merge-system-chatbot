import { Document, Page, View, Text } from "@react-pdf/renderer";
import type { TabularListingSpec } from "../spec/schema.js";
import { z } from "zod";
import { styles, COLORS } from "../chrome/theme.js";
import { HorizontalBarChart, PieChart } from "../primitives/Charts.js";
import { computeAnalytics, pieSlices, type Analytics } from "../primitives/analytics.js";
import { formatCell } from "../primitives/cellUtils.js";
import { Letterhead } from "../chrome/Letterhead.js";
import { MetadataBlock, type RenderContext } from "../chrome/MetadataBlock.js";
import { Footer } from "../chrome/Footer.js";
import { Table } from "../primitives/Table.js";
import { deriveGeometry } from "../spec/normalize.js";

type Spec = z.infer<typeof TabularListingSpec>;

function KpiTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <View style={{ width: "19%", borderWidth: 0.5, borderColor: COLORS.hairline, padding: 5, backgroundColor: COLORS.headerBand }} wrap={false}>
      <Text style={{ fontSize: 6.5, color: COLORS.muted, textTransform: "uppercase" }}>{label}</Text>
      <Text style={{ fontSize: 10, fontWeight: 700, marginTop: 2 }}>{value}</Text>
      {sub ? <Text style={{ fontSize: 6.5, color: COLORS.muted, marginTop: 1 }}>{sub.length > 28 ? `${sub.slice(0, 27)}…` : sub}</Text> : null}
    </View>
  );
}

function AnalyticsSection({ analytics }: { analytics: Analytics }) {
  const col = analytics.valueColumn;
  const fmt = (n: number) => formatCell(n, { ...col, unitKey: undefined }, {});
  const n = analytics.count;
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={{ fontSize: 9, fontWeight: 700, marginBottom: 4 }}>Summary — {col.header}</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }}>
        <KpiTile label={`Total ${col.header}`} value={fmt(analytics.total)} sub={`${n} record${n === 1 ? "" : "s"}`} />
        <KpiTile label="Average" value={fmt(analytics.average)} />
        <KpiTile label="Highest" value={fmt(analytics.highest.value)} sub={analytics.highest.label} />
        <KpiTile label="Lowest" value={fmt(analytics.lowest.value)} sub={analytics.lowest.label} />
        <KpiTile
          label="Top 3 share"
          value={analytics.top3SharePct == null ? "n/a" : `${analytics.top3SharePct}%`}
          sub={analytics.topSharePct == null ? undefined : `Top 1: ${analytics.topSharePct}%`}
        />
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <View style={{ width: "58%" }}>
          <HorizontalBarChart title={`${col.header} by ${analytics.labelKey}`} data={analytics.ranked.slice(0, 10)} formatValue={fmt} />
        </View>
        <View style={{ width: "40%" }}>
          <PieChart title="Share of total" slices={pieSlices(analytics.ranked)} />
        </View>
      </View>
      {analytics.skipped > 0 ? (
        <Text style={{ fontSize: 6.5, color: COLORS.muted, marginTop: 4 }}>
          {analytics.skipped} record(s) had no numeric value and are excluded from the statistics and charts.
        </Text>
      ) : null}
    </View>
  );
}

export function TabularListingDoc({ spec, rows, ctx }: { spec: Spec; rows: Array<Record<string, unknown>>; ctx: RenderContext }) {
  const geometry = deriveGeometry(spec.columns);
  const analytics = spec.report ? computeAnalytics(rows, spec.columns, spec.report.labelKey, spec.report.valueKey) : null;
  const pageStyle = geometry.orientation === "portrait" ? styles.pagePortrait : styles.pageLandscape;

  return (
    <Document>
      <Page size={geometry.size} orientation={geometry.orientation} style={pageStyle}>
        <Letterhead firmScope={ctx.firmScope.length === 1 ? ctx.firmScope[0]! : "All Firms"} />
        <View style={styles.titleSection}>
          <Text>{spec.title}</Text>
        </View>
        {spec.subtitle ? <Text style={{ fontSize: 8, marginBottom: 6, color: "#6b7280" }}>{spec.subtitle}</Text> : null}
        <MetadataBlock ctx={ctx} />
        {analytics ? <AnalyticsSection analytics={analytics} /> : null}
        <Table columns={spec.columns} rows={rows} highlight={spec.highlight} />
        {spec.totals && spec.totals.length > 0 ? (
          <View style={{ marginTop: 6, borderTopWidth: 1, borderTopColor: "#374151", paddingTop: 4 }}>
            {spec.totals.map((t) => {
              const values = rows.map((r) => Number(r[t.col]) || 0);
              const value =
                t.agg === "sum"
                  ? values.reduce((a, b) => a + b, 0)
                  : t.agg === "avg"
                    ? values.reduce((a, b) => a + b, 0) / (values.length || 1)
                    : values.length;
              return (
                <Text key={t.col} style={{ fontSize: 8, fontWeight: 700 }}>
                  {t.agg.toUpperCase()} ({t.col}): {value.toLocaleString("en-IN")}
                </Text>
              );
            })}
          </View>
        ) : null}
        {spec.notes && spec.notes.length > 0 ? (
          <View style={{ marginTop: 6 }}>
            {spec.notes.map((n, i) => (
              <Text key={i} style={{ fontSize: 7, color: "#6b7280" }}>
                • {n}
              </Text>
            ))}
          </View>
        ) : null}
        <Footer />
      </Page>
    </Document>
  );
}
