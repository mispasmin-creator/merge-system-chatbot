/**
 * PDF charts drawn with @react-pdf primitives only (no new dependency).
 * - HorizontalBarChart: Views with percentage widths (long vendor names stay readable).
 * - PieChart: SVG arcs + a View legend (text is laid out by react-pdf, so the
 *   registered NotoSans font and the ₹ glyph are used consistently).
 */
import { View, Text, Svg, Path, Circle } from "@react-pdf/renderer";
import { COLORS, fontFamilyFor } from "../chrome/theme.js";
import type { ChartDatum } from "./analytics.js";

export const PALETTE = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2", "#9ca3af"];

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

export function HorizontalBarChart({
  title,
  data,
  formatValue,
}: {
  title: string;
  data: ChartDatum[];
  formatValue: (n: number) => string;
}) {
  const max = Math.max(...data.map((d) => d.value), 0);
  return (
    <View>
      <Text style={{ fontSize: 9, fontWeight: 700, marginBottom: 4 }}>{title}</Text>
      {data.map((d, i) => {
        const pct = max > 0 && d.value > 0 ? Math.max((d.value / max) * 100, 1) : 0;
        return (
          <View key={`${d.label}-${i}`} style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }} wrap={false}>
            <Text style={{ width: "34%", fontSize: 7, fontFamily: fontFamilyFor(d.label) }}>{truncate(d.label, 26)}</Text>
            <View style={{ width: "46%", height: 8, backgroundColor: "#f3f4f6" }}>
              <View style={{ width: `${pct}%`, height: 8, backgroundColor: PALETTE[0] }} />
            </View>
            <Text style={{ width: "20%", fontSize: 7, textAlign: "right" }}>{formatValue(d.value)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function polar(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

export function PieChart({ title, slices, size = 110 }: { title: string; slices: ChartDatum[]; size?: number }) {
  const total = slices.reduce((s, d) => s + d.value, 0);
  const r = size / 2 - 2;
  const c = size / 2;
  let angle = -Math.PI / 2;

  return (
    <View>
      <Text style={{ fontSize: 9, fontWeight: 700, marginBottom: 4 }}>{title}</Text>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {slices.length === 1 ? (
            <Circle cx={c} cy={c} r={r} fill={PALETTE[0]} />
          ) : (
            slices.map((d, i) => {
              const sweep = (d.value / total) * Math.PI * 2;
              const [x1, y1] = polar(c, c, r, angle);
              const [x2, y2] = polar(c, c, r, angle + sweep);
              const large = sweep > Math.PI ? 1 : 0;
              angle += sweep;
              return (
                <Path
                  key={`${d.label}-${i}`}
                  d={`M ${c} ${c} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`}
                  fill={d.label === "Others" ? PALETTE[6] : PALETTE[i % 6]}
                />
              );
            })
          )}
        </Svg>
        <View style={{ marginLeft: 8, flexGrow: 1 }}>
          {slices.map((d, i) => (
            <View key={`${d.label}-${i}`} style={{ flexDirection: "row", alignItems: "center", marginBottom: 2 }} wrap={false}>
              <View style={{ width: 6, height: 6, backgroundColor: d.label === "Others" ? PALETTE[6] : PALETTE[i % 6], marginRight: 4 }} />
              <Text style={{ fontSize: 7, fontFamily: fontFamilyFor(d.label), color: COLORS.body }}>
                {truncate(d.label, 18)} — {total > 0 ? ((d.value / total) * 100).toFixed(1) : "0.0"}%
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
