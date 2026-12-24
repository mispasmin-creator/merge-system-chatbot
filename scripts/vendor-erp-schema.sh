#!/usr/bin/env bash
# Regenerates prisma/erp.prisma from the backend's real schema.prisma, in the exact
# same way it was originally vendored (see the header this script writes).
#
# Two uses:
#   1. `./scripts/vendor-erp-schema.sh --check`  — CI's schema-drift job. Regenerates
#      into a temp file and diffs against the committed prisma/erp.prisma, ignoring the
#      Vendored: timestamp line. Exits non-zero on any other difference — i.e. the
#      backend's models changed and scope/modelRegistry.ts needs review BEFORE this
#      file is re-vendored.
#   2. `./scripts/vendor-erp-schema.sh`          — actually re-vendor after that review.
#
# Requires the master-system-backend repo checked out as a sibling directory
# (../master-system-backend relative to this repo), matching the three-repo layout
# documented in CLAUDE.md.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The backend keeps its schema as one file per module (prisma/schema/*.prisma).
BACKEND_SCHEMA="$HERE/../master-system-backend/prisma/schema"
DST="$HERE/prisma/erp.prisma"
MODE="${1:-write}"

if ! compgen -G "$BACKEND_SCHEMA/*.prisma" >/dev/null; then
  echo "ERROR: $BACKEND_SCHEMA not found." >&2
  echo "This script expects master-system-backend checked out as a sibling of master-system-chatbot." >&2
  exit 2
fi

if command -v git >/dev/null 2>&1 && git -C "$HERE/../master-system-backend" rev-parse HEAD >/dev/null 2>&1; then
  SHA="$(git -C "$HERE/../master-system-backend" rev-parse HEAD)"
else
  SHA="unknown"
fi
DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

render() {
  local out="$1"
  {
    echo "// ═══════════════════════════════════════════════════════════════════════"
    echo "// VENDORED COPY — DO NOT HAND-EDIT THE MODEL DEFINITIONS BELOW."
    echo "//"
    echo "// Source:    master-system-backend/prisma/schema/*.prisma"
    echo "// Git SHA:   $SHA"
    echo "// Vendored:  $DATE"
    echo "//"
    echo "// This service uses this schema READ-ONLY, via the chatbot_ro Postgres role"
    echo "// (see sql/01-chatbot-ro-role.sql). The generator/datasource blocks below are"
    echo "// OURS (different client output path, different env var — ERP_DATABASE_URL_RO,"
    echo "// not DATABASE_URL) but every model below is copied verbatim from the source"
    echo "// file so that scope/modelRegistry.ts stays reviewable against real column names."
    echo "//"
    echo "// CI's schema-drift job re-generates this file from the same source and diffs it"
    echo "// against what's committed here — see .github/workflows/ci.yml. A mismatch means"
    echo "// the backend schema changed and modelRegistry.ts + this file need review before"
    echo "// the drift check is updated. Never silence that check by hand-editing this file."
    echo "// ═══════════════════════════════════════════════════════════════════════"
    echo ""
    echo "generator client {"
    echo "  provider        = \"prisma-client-js\""
    echo "  output          = \"../packages/service/generated/erp-client\""
    echo "  previewFeatures = [\"driverAdapters\"]"
    echo "}"
    echo ""
    echo "datasource db {"
    echo "  provider = \"postgresql\""
    echo "  url      = env(\"ERP_DATABASE_URL_RO\")"
    echo "}"
    echo ""
    awk '
      /^generator[ \t]/ { in_block="generator"; depth=0 }
      /^datasource[ \t]/ { in_block="datasource"; depth=0 }
      in_block {
        n = gsub(/{/,"{"); depth += n
        n = gsub(/}/,"}"); depth -= n
        if (depth <= 0 && /}/) { in_block=""; next }
        next
      }
      { print }
    ' "$BACKEND_SCHEMA"/*.prisma | tr -d '\r'
  } > "$out"
}

if [[ "$MODE" == "--check" ]]; then
  TMP="$(mktemp)"
  render "$TMP"
  # Ignore the Vendored: timestamp and Git SHA lines when diffing — only model content matters.
  if diff -u \
      <(grep -v -E '^// (Vendored|Git SHA):' "$DST") \
      <(grep -v -E '^// (Vendored|Git SHA):' "$TMP"); then
    echo "OK: prisma/erp.prisma matches master-system-backend/prisma/schema/*.prisma (models only)."
    rm -f "$TMP"
    exit 0
  else
    echo "" >&2
    echo "DRIFT DETECTED: the backend's Prisma schema has changed." >&2
    echo "Review the diff above against scope/modelRegistry.ts (firm columns, new models" >&2
    echo "default to 'refuse' until reviewed) THEN run: ./scripts/vendor-erp-schema.sh" >&2
    rm -f "$TMP"
    exit 1
  fi
else
  render "$DST"
  echo "Re-vendored prisma/erp.prisma from $BACKEND_SCHEMA @ $SHA"
fi
