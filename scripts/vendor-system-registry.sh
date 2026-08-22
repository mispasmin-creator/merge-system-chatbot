#!/usr/bin/env bash
# Regenerates packages/service/src/scope/vendored/systemRegistry.js from the frontend's
# real systems/core/config/systemRegistry.js, verbatim, with a provenance header.
#
# This file (ALL_FIRMS, SYSTEM_REGISTRY, parseUserPermissions, buildAllSystemPermissions)
# is the ONLY code that correctly parses every login.page_access encoding. We vendor it
# UNMODIFIED rather than reimplementing it, so the chatbot's page visibility can be
# proven identical to the UI's — see CLAUDE.md "Reusing the frontend permission parser".
#
# IMPORTANT: this vendored file is fail-open in two documented ways (see
# scope/resolveScope.ts's header comment) and MUST NEVER be called directly from tool
# code. Only resolveScope.ts may import it.
#
# Usage:
#   ./scripts/vendor-system-registry.sh --check   # CI drift job — diff, ignore timestamp/SHA
#   ./scripts/vendor-system-registry.sh           # re-vendor after reviewing the diff

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$HERE/../master-system-frontend/systems/core/config/systemRegistry.js"
DST="$HERE/packages/service/src/scope/vendored/systemRegistry.js"
MODE="${1:-write}"

if [[ ! -f "$SRC" ]]; then
  echo "ERROR: $SRC not found (expects master-system-frontend as a sibling repo)." >&2
  exit 2
fi

if command -v git >/dev/null 2>&1 && git -C "$HERE/../master-system-frontend" rev-parse HEAD >/dev/null 2>&1; then
  SHA="$(git -C "$HERE/../master-system-frontend" rev-parse HEAD)"
else
  SHA="unknown"
fi
DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

render() {
  local out="$1"
  {
    echo "// ═══════════════════════════════════════════════════════════════════════"
    echo "// VENDORED COPY — DO NOT HAND-EDIT. Regenerate with"
    echo "// scripts/vendor-system-registry.sh after reviewing any diff."
    echo "//"
    echo "// Source:   master-system-frontend/systems/core/config/systemRegistry.js"
    echo "// Git SHA:  $SHA"
    echo "// Vendored: $DATE"
    echo "//"
    echo "// This is copied VERBATIM and UNMODIFIED. It is fail-open in two ways"
    echo "// (documented in scope/resolveScope.ts, which is the ONLY permitted caller):"
    echo "//   1. parseUserPermissions() never reads login.firm_name — a CSV/array"
    echo "//      page_access defaults firms to [...ALL_FIRMS]."
    echo "//   2. hasPageAccess() returns true for isAdmin OR isViewOnly, for every"
    echo "//      page and every firm."
    echo "// Never import this file from anywhere except resolveScope.ts."
    echo "// ═══════════════════════════════════════════════════════════════════════"
    echo ""
    cat "$SRC"
  } > "$out"
}

if [[ "$MODE" == "--check" ]]; then
  TMP="$(mktemp)"
  render "$TMP"
  if diff -u \
      <(grep -v -E '^// (Vendored|Git SHA):' "$DST") \
      <(grep -v -E '^// (Vendored|Git SHA):' "$TMP"); then
    echo "OK: vendored systemRegistry.js matches source."
    rm -f "$TMP"
    exit 0
  else
    echo "" >&2
    echo "DRIFT DETECTED: systemRegistry.js changed upstream. Review against" >&2
    echo "resolveScope.ts's four documented divergences, THEN run without --check." >&2
    rm -f "$TMP"
    exit 1
  fi
else
  render "$DST"
  echo "Re-vendored systemRegistry.js from $SRC @ $SHA"
fi
