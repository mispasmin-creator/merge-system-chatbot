#!/usr/bin/env bun
/**
 * Confirms the four font files report-kit needs are present, are real TTFs
 * (not an accidental HTML error page from a failed download — the exact
 * failure mode hit once while building scripts/build-report-fonts.sh), and
 * are STATIC (no `fvar` variation table) — a variable font passing this
 * check would silently break bold rendering (see that script's comment for
 * the full explanation, empirically verified via `pdffonts`).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const FONTS_DIR = path.join(import.meta.dir, "..", "packages", "report-kit", "src", "assets", "fonts");
const REQUIRED = ["NotoSans-Regular.ttf", "NotoSans-Bold.ttf", "NotoSans-Italic.ttf", "NotoSansDevanagari-Regular.ttf"];

let ok = true;

for (const file of REQUIRED) {
  const full = path.join(FONTS_DIR, file);
  if (!existsSync(full)) {
    console.error(`MISSING: ${file} — run scripts/build-report-fonts.sh`);
    ok = false;
    continue;
  }

  const buf = readFileSync(full);
  const magic = buf.subarray(0, 4).toString("latin1");
  if (magic !== "\x00\x01\x00\x00" && magic !== "true" && magic !== "OTTO") {
    console.error(`INVALID: ${file} does not look like a TTF/OTF (magic bytes: ${JSON.stringify(magic)}) — likely a failed download.`);
    ok = false;
    continue;
  }

  // A crude but effective check for a variable font: the 'fvar' table tag
  // appears as a literal ASCII string in the table directory.
  if (buf.includes(Buffer.from("fvar"))) {
    console.error(`VARIABLE FONT: ${file} still has an fvar table — re-run scripts/build-report-fonts.sh (it should produce STATIC instances).`);
    ok = false;
    continue;
  }

  console.log(`OK: ${file} (${(buf.length / 1024).toFixed(0)} KB, static)`);
}

if (!ok) process.exit(1);
console.log("\nAll report fonts present and static.");
