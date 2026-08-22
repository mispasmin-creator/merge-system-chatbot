#!/usr/bin/env bash
# Downloads Noto Sans / Noto Sans Devanagari (Apache 2.0) and produces the
# four STATIC TTFs report-kit needs, via `fonttools varLib.instancer`.
#
# WHY THIS SCRIPT EXISTS (not just a manual download): Google Fonts' current
# distribution of these families is VARIABLE-AXIS ONLY (a single file with a
# wght 100-900 axis, plus a separate Italic variable file) — there is no
# static per-weight TTF hosted anywhere reliable. Verified empirically:
# registering the same variable-font file at fontWeight:400 AND fontWeight:700
# via @react-pdf's Font.register does NOT produce two distinct weights —
# fontkit (the reading library @react-pdf uses) has no API to select a
# variation axis position at registration time, so both registrations
# resolve to the file's default instance and bold text silently renders as
# regular weight. `fonttools varLib.instancer --static` actually pins the
# axis and re-saves real, distinct static glyph outlines — confirmed via
# `pdffonts` showing 4 separate embedded font subsets after this script runs,
# vs. 1 before.
#
# Requires: uv (https://docs.astral.sh/uv/) — runs fonttools via `uvx`,
# no persistent Python environment needed for this one-off asset build.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FONTS_DIR="$HERE/packages/report-kit/src/assets/fonts"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if ! command -v uv >/dev/null 2>&1; then
  echo "ERROR: uv is required (https://docs.astral.sh/uv/)." >&2
  exit 2
fi

echo "Downloading variable fonts..."
curl -sL -o "$TMP_DIR/NotoSans-VF.ttf" \
  "https://github.com/google/fonts/raw/main/ofl/notosans/NotoSans%5Bwdth%2Cwght%5D.ttf"
curl -sL -o "$TMP_DIR/NotoSans-Italic-VF.ttf" \
  "https://github.com/google/fonts/raw/main/ofl/notosans/NotoSans-Italic%5Bwdth%2Cwght%5D.ttf"
curl -sL -o "$TMP_DIR/NotoSansDevanagari-VF.ttf" \
  "https://github.com/google/fonts/raw/main/ofl/notosansdevanagari/NotoSansDevanagari%5Bwdth%2Cwght%5D.ttf"

echo "Instancing static weights (this may print 'Attempting to fix OTLOffsetOverflowError' — expected, fonttools handles it automatically)..."
uvx --from fonttools fonttools varLib.instancer --static \
  -o "$FONTS_DIR/NotoSans-Regular.ttf" "$TMP_DIR/NotoSans-VF.ttf" wght=400 wdth=100
uvx --from fonttools fonttools varLib.instancer --static \
  -o "$FONTS_DIR/NotoSans-Bold.ttf" "$TMP_DIR/NotoSans-VF.ttf" wght=700 wdth=100
uvx --from fonttools fonttools varLib.instancer --static \
  -o "$FONTS_DIR/NotoSans-Italic.ttf" "$TMP_DIR/NotoSans-Italic-VF.ttf" wght=400 wdth=100
uvx --from fonttools fonttools varLib.instancer --static \
  -o "$FONTS_DIR/NotoSansDevanagari-Regular.ttf" "$TMP_DIR/NotoSansDevanagari-VF.ttf" wght=400

echo ""
echo "Done. Verify with:"
echo "  file $FONTS_DIR/*.ttf   # should all say 'TrueType Font data', none 'HTML'"
echo "  bun run scripts/verify-report-fonts.ts"
