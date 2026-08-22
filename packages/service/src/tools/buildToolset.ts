/**
 * Converts the toolset visible to a given scope (toolsForScope) into OpenAI's
 * function-calling tool format. `strict: true` + zodToJsonSchema's
 * `additionalProperties: false` (guard layer 2, CLAUDE.md) means the model
 * literally cannot pass an object shape our Zod schema doesn't already allow.
 */
import { zodToJsonSchema } from "zod-to-json-schema";
import type { Scope } from "../scope/resolveScope.js";
import { toolsForScope, type ToolDefinition } from "./registry.js";

export interface OpenAiToolSpec {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    strict: true;
  };
}

export function buildToolset(scope: Scope): { specs: OpenAiToolSpec[]; allowedNames: ReadonlySet<string> } {
  const tools = toolsForScope(scope);
  const specs = tools.map((tool) => toOpenAiSpec(tool));
  const allowedNames = new Set(tools.map((t) => t.name));
  return { specs, allowedNames };
}

function toOpenAiSpec(tool: ToolDefinition): OpenAiToolSpec {
  const schema = zodToJsonSchema(tool.argsSchema, { target: "openAi" }) as Record<string, unknown>;
  // zodToJsonSchema with target:'openAi' already sets additionalProperties:false for
  // object schemas, but we assert it explicitly — a silent zod-to-json-schema version
  // bump that changes this default must not quietly re-open the door.
  if (schema.type === "object" && schema.additionalProperties !== false) {
    schema.additionalProperties = false;
  }
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: schema,
      strict: true,
    },
  };
}
