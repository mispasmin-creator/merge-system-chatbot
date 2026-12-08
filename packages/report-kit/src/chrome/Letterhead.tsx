/**
 * The PDF header is intentionally just the word "Report" — no company name,
 * address, e-mail or logo (product decision). The report title is shown in the
 * title band directly below it.
 */
import { View, Text } from "@react-pdf/renderer";
import { styles } from "./theme.js";

export interface LetterheadProps {
  /** Kept for call-site compatibility; the header no longer shows firm identity. */
  firmScope?: string;
}

export function Letterhead(_props: LetterheadProps) {
  return (
    <View style={styles.headerRow}>
      <Text style={{ fontWeight: 700, fontSize: 12 }}>Report</Text>
    </View>
  );
}
