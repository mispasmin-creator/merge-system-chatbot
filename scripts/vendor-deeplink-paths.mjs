#!/usr/bin/env node
/**
 * Extracts the REAL page path list per system from
 * master-system-frontend/app/<system>/[[...slug]]/page.tsx, mechanically (regex over the
 * source, not hand-transcribed) so build_deeplink's allow-list can never drift
 * from what actually renders — CLAUDE.md is explicit that this is the correct
 * source of truth, NOT systemRegistry.js (stale for freight-payment) and NOT
 * DashboardLayout.tsx (a hand-duplicated copy).
 *
 * Two patterns exist in the wild and both are extracted:
 *   1. A `*Tabs` array literal: { id: "...", label: "...", path: "/foo" }
 *   2. Inline JSX <Route path="/foo" ...> (freight-payment only, confirmed
 *      structurally different from every other system)
 *
 * Usage:
 *   node scripts/vendor-deeplink-paths.mjs --check   # CI drift job
 *   node scripts/vendor-deeplink-paths.mjs           # re-vendor
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(HERE, "..");
const FRONTEND_ROOT = path.join(REPO_ROOT, "..", "master-system-frontend");
// Written to BOTH packages: the service's build_deeplink tool validates
// against it server-side, and the widget uses the same data client-side to
// render deep-link chips without a round-trip. Single source of truth,
// written twice by this script rather than one package importing the other
// (they're independent Bun/npm packages with separate build outputs).
const TARGETS = [
  path.join(REPO_ROOT, "packages", "service", "src", "scope", "vendored", "deeplinkPaths.generated.ts"),
  path.join(REPO_ROOT, "packages", "widget", "src", "lib", "deeplinkPaths.generated.ts"),
];

const SYSTEMS = [
  "purchase", "order", "production", "store", "checklist",
  "inventory", "services", "payment", "repair", "rm-sales", "freight-payment",
];

function extractTabsArrayPaths(source) {
  // Matches path: "/foo" or path="/foo" inside an object/JSX literal, tolerant
  // of both quote styles and either `path:` (object) or `path=` (JSX attr).
  const results = [];
  const re = /(?:label|id)\s*:\s*["']([^"']*)["'][^}]*?path\s*:\s*["']([^"']*)["']/g;
  let m;
  while ((m = re.exec(source))) {
    results.push({ label: m[1], path: m[2] });
  }
  return results;
}

function extractJsxRoutePaths(source) {
  const results = [];
  const re = /<Route\s+path=["']([^"']*)["']/g;
  let m;
  while ((m = re.exec(source))) {
    if (m[1] === "*") continue; // catch-all redirect, not a real page
    results.push({ label: null, path: m[1] });
  }
  return results;
}

function extractForSystem(sysKey) {
  const file = path.join(FRONTEND_ROOT, "app", sysKey, "[[...slug]]", "page.tsx");
  if (!existsSync(file)) {
    return { sysKey, error: `page.tsx not found for ${sysKey}` };
  }
  const source = readFileSync(file, "utf8");
  const viaTabs = extractTabsArrayPaths(source);
  const viaRoutes = viaTabs.length === 0 ? extractJsxRoutePaths(source) : [];
  const entries = viaTabs.length > 0 ? viaTabs : viaRoutes;
  const paths = [...new Set(entries.map((e) => e.path))].filter((p) => p !== "*");
  return { sysKey, paths, extractedVia: viaTabs.length > 0 ? "tabs-array" : "jsx-routes" };
}

function render() {
  let sha = "unknown";
  try {
    sha = execSync("git rev-parse HEAD", { cwd: FRONTEND_ROOT }).toString().trim();
  } catch {
    /* not a git repo or git unavailable — leave as unknown */
  }
  const date = new Date().toISOString();

  const perSystem = SYSTEMS.map(extractForSystem);
  const errors = perSystem.filter((r) => r.error);
  if (errors.length > 0) {
    console.error("Errors extracting paths:", errors);
    process.exit(2);
  }

  const lines = [];
  lines.push("// ═══════════════════════════════════════════════════════════════════════");
  lines.push("// VENDORED / GENERATED — DO NOT HAND-EDIT.");
  lines.push("//");
  lines.push("// Source:   master-system-frontend/app/<system>/[[...slug]]/page.tsx (all 11 systems)");
  lines.push(`// Git SHA:  ${sha}`);
  lines.push(`// Vendored: ${date}`);
  lines.push("//");
  lines.push("// Mechanically extracted, not hand-transcribed — see");
  lines.push("// scripts/vendor-deeplink-paths.mjs. This is the allow-list build_deeplink");
  lines.push("// validates against; it is deliberately extracted from app/<system>/page.tsx");
  lines.push("// (what actually renders) rather than systemRegistry.js (stale for");
  lines.push("// freight-payment) or DashboardLayout.tsx (a hand-duplicated copy).");
  lines.push("//");
  lines.push("// CI's schema-drift job re-runs this script with --check and diffs the");
  lines.push("// output against what's committed here.");
  lines.push("// ═══════════════════════════════════════════════════════════════════════");
  lines.push("");
  lines.push("export const DEEPLINK_PATHS: Record<string, readonly string[]> = {");
  for (const { sysKey, paths } of perSystem) {
    lines.push(`  "${sysKey}": [`);
    for (const p of paths) {
      lines.push(`    ${JSON.stringify(p)},`);
    }
    lines.push(`  ],`);
  }
  lines.push("};");
  lines.push("");
  return lines.join("\n") + "\n";
}

const mode = process.argv[2] === "--check" ? "check" : "write";
const rendered = render();

const stripTimestamps = (s) => s.replace(/^\/\/ (Vendored|Git SHA):.*$/gm, "");

if (mode === "check") {
  let anyDrift = false;
  for (const dst of TARGETS) {
    if (!existsSync(dst)) {
      console.error(`DRIFT: ${dst} does not exist yet — run without --check.`);
      anyDrift = true;
      continue;
    }
    const committed = readFileSync(dst, "utf8");
    if (stripTimestamps(committed) !== stripTimestamps(rendered)) {
      console.error(`DRIFT DETECTED in ${dst}: frontend page.tsx path lists changed.`);
      anyDrift = true;
    }
  }
  if (anyDrift) process.exit(1);
  console.log("OK: both deeplinkPaths.generated.ts copies match the frontend's real page.tsx path lists.");
} else {
  for (const dst of TARGETS) {
    writeFileSync(dst, rendered);
    console.log(`Wrote ${dst}`);
  }
}
