/**
 * Layering lint (`bun run lint:layering`).
 *
 * The rule (see db/erp.client.ts and repos/base.repo.ts): tool implementations
 * under src/tools/impl/** reach the ERP ONLY through repos/** (which enforce the
 * firm-scope predicate and read-only access) or erpApi/**, and must NEVER import
 * the raw database clients in src/db/**. A tool that grabs a Prisma client
 * directly would bypass `assertScoped`, i.e. the tenant/firm isolation.
 *
 * Exits non-zero listing every offending import.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../src/tools/impl/", import.meta.url));

// Matches: import ... from "<anything>/db/<x>"  |  import("<...>/db/...")  |  require("<...>/db/...")
const FORBIDDEN = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](?:\.\.?\/)+(?:[^"']*\/)?db\/[^"']*["']/g;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

const violations: string[] = [];
for (const file of walk(ROOT)) {
  const src = readFileSync(file, "utf8");
  const lines = src.split(/\r?\n/);
  lines.forEach((line, i) => {
    FORBIDDEN.lastIndex = 0;
    if (FORBIDDEN.test(line)) violations.push(`${relative(process.cwd(), file)}:${i + 1}: ${line.trim()}`);
  });
}

if (violations.length > 0) {
  console.error("Layering violation: tools/impl/** must not import src/db/** (use repos/** or erpApi/**):\n");
  for (const v of violations) console.error("  " + v);
  process.exit(1);
}
console.log(`Layering OK: no tools/impl/** file imports src/db/**.`);
