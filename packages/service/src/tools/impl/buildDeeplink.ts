/**
 * Produces a deep link into the host app: /<system>#<hashPath>. The model
 * emits a STRUCTURED reference (system + pageKey), never a raw URL — this
 * tool is the only thing that turns that into a path, and it validates the
 * page against the caller's own grants first. CLAUDE.md is explicit that a
 * hallucinated or ERP-field-injected link must never become a navigation
 * primitive; refusing to link to a page the caller can't open is how that's
 * enforced here (the widget applies its OWN allow-list check independently —
 * defense in depth, not redundant).
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { SYSTEM_REGISTRY } from "../../scope/vendored/systemRegistry.js";
import { DEEPLINK_PATHS } from "../../scope/vendored/deeplinkPaths.generated.js";
import { optionalNullable } from "../openAiSafeTypes.js";

const SYSTEM_KEYS = Object.keys(DEEPLINK_PATHS) as [string, ...string[]];

const ArgsSchema = z
  .object({
    system: z.enum(SYSTEM_KEYS),
    pageKey: z.string().describe("The page key from page_directory, e.g. 'Indent' for purchase."),
    label: optionalNullable(z.string().max(60)).describe("Human-readable link text, e.g. 'Open Indent RI-001'."),
  })
  .strict();

registerTool({
  name: "build_deeplink",
  description:
    "Builds a link to a specific page in the app, e.g. the Indent screen in Purchase. " +
    "Only produces a link for pages the CALLER can actually open — refuses otherwise. " +
    "Use this instead of describing a URL or path yourself.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const compositeKey = `${args.system}:${args.pageKey}`;
    if (!ctx.scope.pages.has(compositeKey) && !ctx.scope.systems.has(args.system)) {
      return { ok: false, reason: "no_page_access", rowCount: 0, truncated: false };
    }
    if (!ctx.scope.pages.has(compositeKey)) {
      return { ok: false, reason: "no_page_access", rowCount: 0, truncated: false };
    }

    const sysEntry = SYSTEM_REGISTRY[args.system];
    const page = sysEntry?.pages.find((p) => p.key === args.pageKey);
    if (!page) {
      return { ok: false, reason: "unknown_page", rowCount: 0, truncated: false };
    }

    const allowedPaths = DEEPLINK_PATHS[args.system] ?? [];
    if (!allowedPaths.includes(page.path)) {
      // The page exists in SYSTEM_REGISTRY but not in the mechanically-extracted
      // path allow-list — registry drift (documented as a known issue for
      // freight-payment). Refuse rather than emit a link that 404s or, worse,
      // hits an unintended route.
      return { ok: false, reason: "path_not_verified", rowCount: 0, truncated: false };
    }

    return {
      ok: true,
      system: args.system,
      hashPath: page.path,
      label: args.label ?? `Open ${page.label}`,
      rowCount: 1,
      truncated: false,
    };
  },
});
