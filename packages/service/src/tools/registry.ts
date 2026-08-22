/**
 * The tool registry — name → {schema, systems, pages, handler}. buildToolset()
 * (below) is what turns this into the OpenAI tool list for a given request,
 * FROZEN once computed (Invariant #2: a tool the caller can't use is not in
 * the model's toolset — tool results can never add a tool mid-conversation).
 *
 * Universal contract (CLAUDE.md's tool catalog section): no tool schema takes
 * a firm/user/tenant parameter for SCOPE purposes. An optional `firmFilter`
 * may only NARROW within the resolved set — see scope/resolveScope.ts's
 * firmsForPage(), which throws FirmNotInScopeError rather than falling back
 * to "all" when the caller names a firm outside their grant.
 */
import type { z } from "zod";
import type { Scope } from "../scope/resolveScope.js";
import type { ToolContext } from "./execute.js";

export interface ToolDefinition<TArgs = unknown, TResult = unknown> {
  name: string;
  description: string;
  /** Zod schema for arguments — also the source of the OpenAI JSON Schema (strict, additionalProperties:false). */
  argsSchema: z.ZodType<TArgs>;
  /**
   * Which system(s) this tool exposes data for. A tool is included in a
   * caller's toolset only if scope.systems intersects this list (or the tool
   * declares systems:'any' for cross-system tools like bottleneck_summary).
   */
  systems: string[] | "any";
  /**
   * Optional: further restrict to specific "system:pageKey" grants, for tools
   * whose data maps to one exact page rather than a whole system.
   */
  requiresAnyPage?: string[];
  handler: (args: TArgs, ctx: ToolContext) => Promise<TResult>;
}

const REGISTRY = new Map<string, ToolDefinition>();

/**
 * `TSchema extends z.ZodType` + `TArgs = z.output<TSchema>` (rather than the
 * schema declaring `z.ZodType<TArgs>` and letting TArgs be inferred
 * positionally) avoids a real TypeScript inference quirk: for a schema
 * containing `.default(...)` fields, inferring TArgs directly against
 * `z.ZodType<TArgs>` picks up the contravariant (INPUT) side of ZodType's
 * method signatures, producing e.g. `{ limit?: number }` instead of the
 * correct parsed OUTPUT type `{ limit: number }` the handler actually
 * receives at runtime (Zod applies `.default()` during parse). Deriving
 * TArgs explicitly from `z.output<TSchema>` sidesteps that entirely.
 */
export function registerTool<TSchema extends z.ZodType, TResult>(def: {
  name: string;
  description: string;
  argsSchema: TSchema;
  systems: string[] | "any";
  requiresAnyPage?: string[];
  handler: (args: z.output<TSchema>, ctx: ToolContext) => Promise<TResult>;
}): void {
  if (REGISTRY.has(def.name)) {
    throw new Error(`Tool "${def.name}" is already registered — names must be unique.`);
  }
  REGISTRY.set(def.name, def as unknown as ToolDefinition);
}

export function getTool(name: string): ToolDefinition | undefined {
  return REGISTRY.get(name);
}

export function allTools(): ToolDefinition[] {
  return [...REGISTRY.values()];
}

/**
 * Returns only the tools this scope may see. This is Invariant #2's actual
 * implementation — called once per request and the result is never mutated
 * or extended for the rest of that request's lifetime.
 */
export function toolsForScope(scope: Scope): ToolDefinition[] {
  return allTools().filter((tool) => {
    if (tool.systems === "any") {
      // Cross-system tools still require SOME granted system — a caller with
      // zero systems gets zero tools, never a false sense of "nothing to see".
      if (scope.systems.size === 0 && !tool.name.startsWith("get_my_scope")) return false;
    } else if (!tool.systems.some((s) => scope.systems.has(s))) {
      return false;
    }
    if (tool.requiresAnyPage && !tool.requiresAnyPage.some((p) => scope.pages.has(p))) {
      return false;
    }
    return true;
  });
}
