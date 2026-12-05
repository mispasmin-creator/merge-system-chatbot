#!/usr/bin/env bash
# Copies the letterhead logo from the frontend's public/ directory — the ONLY
# asset the app currently embeds into a generated PDF (see
# systems/store/components/views/CreatePO.tsx:519-532's getLogoBase64 helper,
# and POPdf.tsx's letterhead layout, which report-kit's chrome/Letterhead.tsx
# mirrors so these reports read as siblings of the existing PO PDFs).
#
# report-kit base64-encodes this ONCE at service boot (see chrome/theme.ts),
# not per-report, so this stays a small binary asset copied at build time
# rather than fetched at request time.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${LOGO_SRC:-$HERE/../master-system-frontend/public/Passary.jpeg}"
DST="$HERE/packages/report-kit/src/assets/Passary.jpeg"

if [[ ! -f "$SRC" ]]; then
  echo "ERROR: $SRC not found (expects master-system-frontend as a sibling repo, or set LOGO_SRC=/path/to/logo.jpeg)." >&2
  exit 2
fi

cp "$SRC" "$DST"
echo "Copied $SRC -> $DST"
