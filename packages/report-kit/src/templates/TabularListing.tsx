import { Document, Page, View, Text } from "@react-pdf/renderer";
import type { TabularListingSpec } from "../spec/schema.js";
import { z } from "zod";
import { styles } from "../chrome/theme.js";
import { Letterhead } from "../chrome/Letterhead.js";
import { MetadataBlock, type RenderContext } from "../chrome/MetadataBlock.js";
import { Footer } from "../chrome/Footer.js";
import { Table } from "../primitives/Table.js";
import { deriveGeometry } from "../spec/normalize.js";

type Spec = z.infer<typeof TabularListingSpec>;

export function TabularListingDoc({ spec, rows, ctx }: { spec: Spec; rows: Array<Record<string, unknown>>; ctx: RenderContext }) {
  const geometry = deriveGeometry(spec.columns);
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
