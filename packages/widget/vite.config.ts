import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

/**
 * Library-mode build producing a hashed entry + chunks (CLAUDE.md §A1.4):
 * a tiny stable bootstrap at /embed/v1/widget.js dynamically imports the
 * real hashed bundle, so a widget update never requires a frontend rebuild.
 *
 * `build.lib` (not a bare rollupOptions.input) is required here — confirmed
 * live: without it, Rollup treats entry.ts's exports as purely internal to
 * the bundle and mangles/removes their names during minification, so the
 * bootstrap's `mod.mountWidget(config)` call failed with "mountWidget is
 * not a function" (the real export had been renamed to a single mangled
 * letter). `lib.formats: ['es']` + `lib.fileName` preserves the ES module
 * export surface so the bootstrap can actually call into it.
 *
 * Bundle budget (CLAUDE.md §A1.3): ≤120KB gzip eager. No icon library, no
 * framer-motion, no date library — enforced by review, not by tooling here.
 */
export default defineConfig({
  plugins: [react()],
  // Explicit define is required here — confirmed live: without it, React and
  // React-DOM's own `process.env.NODE_ENV !== "production"` guards left BOTH
  // the development and production code paths in the bundle (grep for
  // "react.development"/"react-dom.development" alongside the .production
  // versions in the output — both were present), tripling the gzip size.
  // Vite's `mode` alone does not propagate into library-mode builds the same
  // way it does for app builds, so this must be set explicitly.
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    target: "es2022",
    outDir: "dist",
    lib: {
      entry: path.resolve(__dirname, "src/entry.ts"),
      formats: ["es"],
      fileName: () => "widget.[hash].js",
    },
    rollupOptions: {
      output: {
        chunkFileNames: "chunk.[name].[hash].js",
        assetFileNames: "asset.[name].[hash][extname]",
      },
    },
  },
});
