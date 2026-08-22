import { z } from "zod";
import { registerTool } from "../registry.js";

const ArgsSchema = z.object({}).strict();

registerTool({
  name: "get_my_scope",
  description:
    "Returns the calling user's own access: which systems, pages and firms they are " +
    "permitted to see, and whether their access is admin/read-only. Use this first if " +
    "you are unsure whether the user can see a given system or firm, or to answer a " +
    "direct question like 'what can I see' / 'which firms do I have access to'.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(_args, ctx) {
    const scope = ctx.scope;
    return {
      isAdmin: scope.isAdmin,
      isViewOnly: scope.isViewOnly,
      systems: [...scope.systems],
      firms: [...scope.firms],
      pageCount: scope.pages.size,
      rowCount: 1,
    };
  },
});
