import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Library-mode build producing a hashed entry + chunks (CLAUDE.md §A1.4):
 * a tiny stable bootstrap at /embed/v1/widget.js dynamically imports the
 * real hashed bundle, so a widget update never requires a frontend rebuild.
 *
 * Bundle budget (CLAUDE.md §A1.3): ≤120KB gzip eager. No icon library, no
 * framer-motion, no date library — enforced by review, not by tooling here.
 */
export default defineConfig({
  plugins: [react()],
  build: {
    target: "es2022",
    outDir: "dist",
    rollupOptions: {
      input: "src/entry.ts",
      output: {
        entryFileNames: "widget.[hash].js",
        chunkFileNames: "chunk.[name].[hash].js",
        assetFileNames: "asset.[name].[hash][extname]",
      },
    },
  },
});
