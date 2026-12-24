#!/usr/bin/env node
/**
 * Builds the widget (vite build), then stages it under
 * packages/service/public/embed/ in the two-tier shape CLAUDE.md describes:
 *
 *   GET /embed/v1/widget.js   — ~700B bootstrap, no-cache + ETag, dynamically
 *                                imports the real hashed bundle
 *   GET /embed/assets/*       — the hashed entry + chunks, immutable/max-age=1y
 *
 * The frontend's <script src> for the bootstrap NEVER changes across chatbot
 * deploys — only the bootstrap's internal reference to the current hash
 * changes — so shipping a widget update never requires a frontend rebuild.
 */
import { execSync } from "node:child_process";
import { readdirSync, copyFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(HERE, "..");
const WIDGET_DIR = path.join(REPO_ROOT, "packages", "widget");
const WIDGET_DIST = path.join(WIDGET_DIR, "dist");
const SERVICE_EMBED_DIR = path.join(REPO_ROOT, "packages", "service", "public", "embed");
const ASSETS_DIR = path.join(SERVICE_EMBED_DIR, "assets");

console.log("Building widget...");
// NODE_ENV is forced: Bun loads this repo's .env (NODE_ENV=development), and a development JSX
// build does not run against the production React in the bundle ("jsxDEV is not a function").
execSync("bunx vite build", {
  cwd: WIDGET_DIR,
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production" },
});

if (existsSync(ASSETS_DIR)) rmSync(ASSETS_DIR, { recursive: true });
mkdirSync(ASSETS_DIR, { recursive: true });

const files = readdirSync(WIDGET_DIST);
const entryFile = files.find((f) => f.startsWith("widget.") && f.endsWith(".js"));
if (!entryFile) {
  console.error("Could not find the built entry file (expected widget.<hash>.js) in", WIDGET_DIST);
  process.exit(1);
}

for (const f of files) {
  copyFileSync(path.join(WIDGET_DIST, f), path.join(ASSETS_DIR, f));
}

const bootstrap = `// Stable bootstrap — this file's URL never changes across chatbot deploys.
// Served with Cache-Control: no-cache, must-revalidate + ETag (see app.ts),
// so the browser always re-fetches this ~700B file to learn the current hash,
// while the hashed asset it imports is cached for a year.
//
// This runs as a real <script type="module"> DOM element (injected by the
// frontend's ChatbotLoader.tsx), so import.meta.url safely gives THIS file's
// own URL — document.currentScript would be null for a module script even
// here, and is unconditionally null inside the dynamically-imported chunk
// below, which is why config must be read HERE (real script, real dataset)
// and forwarded explicitly rather than re-read after import().
if (!window.__PASSARY_CHAT_LOADING__) {
  window.__PASSARY_CHAT_LOADING__ = true;
  const thisScript = document.getElementById("passary-chat-bootstrap");
  const config = {
    apiBase: thisScript?.dataset.apiBase ?? "",
    pathname: thisScript?.dataset.pathname ?? window.location.pathname,
  };
  const base = new URL(".", import.meta.url).href.replace(/\\/v1\\/$/, "/assets/");
  import(base + ${JSON.stringify(entryFile)})
    .then((mod) => {
      // The host removes this tag on logout; don't mount if that happened while loading.
      if (document.getElementById("passary-chat-bootstrap") === thisScript) mod.mountWidget(config);
    })
    .catch((e) => {
      console.error("[passary-chat] failed to load widget bundle:", e);
    });
}
`;

writeFileSync(path.join(SERVICE_EMBED_DIR, "widget.js"), bootstrap);
console.log(`Staged ${files.length} asset file(s) and wrote bootstrap referencing ${entryFile}`);
