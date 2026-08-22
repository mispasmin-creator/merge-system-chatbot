/**
 * Lists pages the caller may see, optionally filtered by system or a fuzzy
 * label query. This is a read-only DIRECTORY lookup over SYSTEM_REGISTRY's
 * static page metadata (label/path), not a permission decision — the actual
 * gating already happened in resolveScope.ts, and this tool only ever shows
 * pages already present in scope.pages. Reading SYSTEM_REGISTRY directly here
 * (rather than through resolveScope) is safe BECAUSE we filter every result
 * against scope.pages before returning it.
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { SYSTEM_REGISTRY } from "../../scope/vendored/systemRegistry.js";
import { optionalNullable } from "../openAiSafeTypes.js";

const ArgsSchema = z
  .object({
    system: optionalNullable(z.string()).describe("Restrict to one system key, e.g. 'purchase'."),
    query: optionalNullable(z.string().max(80)).describe("Fuzzy match against page labels."),
  })
  .strict();

registerTool({
  name: "page_directory",
  description:
    "Lists the workflow pages/tabs the caller can see, with their labels and hash-router " +
    "paths (for building deep links). Use this to find the exact page key for a business " +
    "term the user mentioned (e.g. 'HOD approval', 'lab testing') before calling other tools.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const scope = ctx.scope;
    const rows: Array<{ system: string; pageKey: string; label: string; path: string }> = [];

    for (const [sysKey, sysEntry] of Object.entries(SYSTEM_REGISTRY)) {
      if (args.system && sysKey !== args.system) continue;
      for (const page of sysEntry.pages) {
        const compositeKey = `${sysKey}:${page.key}`;
        if (!scope.pages.has(compositeKey)) continue; // never list a page the caller can't use
        if (args.query && !page.label.toLowerCase().includes(args.query.toLowerCase())) continue;
        rows.push({ system: sysKey, pageKey: page.key, label: page.label, path: page.path });
      }
    }

    return { rows, rowCount: rows.length, truncated: false };
  },
});
