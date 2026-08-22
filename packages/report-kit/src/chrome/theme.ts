/**
 * StyleSheet tokens (slate structure, matching POPdf.tsx's palette — NOT the
 * app's brand green, per CLAUDE.md's report design spec) + font registration.
 *
 * Font.register is called ONCE at module load, not per-report. Throws with a
 * clear, actionable message if the TTFs aren't present — see
 * assets/fonts/README.md — rather than silently falling back to PDF
 * standard-14 Helvetica, which is missing ₹ (U+20B9) entirely (the exact bug
 * already live in the app's own POPdf.tsx).
 */
import { Font, StyleSheet } from "@react-pdf/renderer";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const FONTS_DIR = fileURLToPath(new URL("../assets/fonts/", import.meta.url));

const REQUIRED_FONTS = [
  { family: "NotoSans", weight: 400 as const, style: "normal" as const, file: "NotoSans-Regular.ttf" },
  { family: "NotoSans", weight: 700 as const, style: "normal" as const, file: "NotoSans-Bold.ttf" },
  { family: "NotoSans", weight: 400 as const, style: "italic" as const, file: "NotoSans-Italic.ttf" },
  { family: "NotoSansDevanagari", weight: 400 as const, style: "normal" as const, file: "NotoSansDevanagari-Regular.ttf" },
];

let registered = false;

export class MissingFontError extends Error {
  constructor(file: string) {
    super(
      `Required font file missing: ${path.join(FONTS_DIR, file)}. ` +
        `See packages/report-kit/src/assets/fonts/README.md for how to obtain it. ` +
        `Refusing to fall back to PDF standard-14 Helvetica, which is missing the ₹ glyph (U+20B9) entirely.`
    );
    this.name = "MissingFontError";
  }
}

export function ensureFontsRegistered(): void {
  if (registered) return;

  for (const f of REQUIRED_FONTS) {
    const full = path.join(FONTS_DIR, f.file);
    if (!existsSync(full)) {
      throw new MissingFontError(f.file);
    }
  }

  Font.register({
    family: "NotoSans",
    fonts: [
      { src: path.join(FONTS_DIR, "NotoSans-Regular.ttf"), fontWeight: 400, fontStyle: "normal" },
      { src: path.join(FONTS_DIR, "NotoSans-Bold.ttf"), fontWeight: 700, fontStyle: "normal" },
      { src: path.join(FONTS_DIR, "NotoSans-Italic.ttf"), fontWeight: 400, fontStyle: "italic" },
    ],
  });
  Font.register({
    family: "NotoSansDevanagari",
    fonts: [{ src: path.join(FONTS_DIR, "NotoSansDevanagari-Regular.ttf"), fontWeight: 400, fontStyle: "normal" }],
  });

  registered = true;
}

const DEVANAGARI_RANGE = /[ऀ-ॿ]/;

/** @react-pdf has no per-glyph font fallback — cell renderers must call this explicitly. */
export function fontFamilyFor(text: string | null | undefined): string {
  return text != null && DEVANAGARI_RANGE.test(text) ? "NotoSansDevanagari" : "NotoSans";
}

export const COLORS = {
  frame: "#374151",
  hairline: "#d1d5db",
  headerBand: "#f8fafc",
  body: "#1f2937",
  muted: "#6b7280",
  titleBand: "#e2e8f0",
  zebra: "#f9fafb",
};

/**
 * Keyed exactly by spec/schema.ts's HighlightStyle enum
 * (good|warn|bad|emphasis|muted) — every enum member MUST have an entry
 * here, checked by tests/highlightStyles.test.ts.
 */
export const HIGHLIGHT_COLORS = {
  good: { bg: "#dcfce7", fg: "#15803d" },
  warn: { bg: "#fef9c3", fg: "#a16207" },
  bad: { bg: "#fee2e2", fg: "#b91c1c" },
  emphasis: { bg: "#dbeafe", fg: "#1d4ed8" },
  muted: { bg: "#f3f4f6", fg: "#6b7280" },
} as const;

export const styles = StyleSheet.create({
  pagePortrait: { padding: 24, fontFamily: "NotoSans", fontSize: 9, color: COLORS.body },
  pageLandscape: { padding: 20, fontFamily: "NotoSans", fontSize: 9, color: COLORS.body },
  headerRow: {
    flexDirection: "row",
    backgroundColor: COLORS.headerBand,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.frame,
    paddingBottom: 8,
    marginBottom: 8,
  },
  logoContainer: { width: "25%" },
  logo: { width: 100, height: 60, objectFit: "contain" },
  companyInfo: { width: "75%", textAlign: "right" },
  titleSection: {
    backgroundColor: COLORS.titleBand,
    padding: 6,
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 2,
    fontSize: 11,
    fontWeight: 700,
  },
  metadataBlock: {
    borderWidth: 0.5,
    borderColor: COLORS.hairline,
    padding: 6,
    marginBottom: 8,
    fontSize: 7,
    color: COLORS.muted,
  },
  footer: {
    position: "absolute",
    bottom: 16,
    left: 24,
    right: 24,
    fontSize: 7,
    color: COLORS.muted,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 0.5,
    borderTopColor: COLORS.hairline,
    paddingTop: 4,
  },
});
