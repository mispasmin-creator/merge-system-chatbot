/**
 * OpenAI's structured/strict function-calling JSON Schema validator rejects
 * certain valid-JSON-Schema constructs — confirmed live: `z.record(z.union([...]))`
 * (used for a free-form `filters` object) compiles to a schema containing a
 * `not` keyword deep in the union branches, and the real error returned was:
 *
 *   "Invalid schema for function 'count_where': context=('properties',
 *   'filters', 'anyof', '0', 'anyof', '0'), Unsupported keywords ('not',)."
 *
 * This is not a cosmetic type preference — a tool with this shape fails to
 * register as a callable function AT ALL (the whole request 400s), so every
 * tool that used z.record() for filters was completely broken until fixed.
 *
 * The fix: represent "an open set of key/value filters" as an ARRAY of
 * {key, value} objects instead of a record type. Arrays-of-objects compile to
 * a schema OpenAI accepts. compileFiltersArray() below converts the array
 * back into the plain object shape entityAllowlist.ts's compileFilters()
 * already expects, so only the tool arg schema changes, not the filter logic.
 */
import { z } from "zod";

/**
 * A second, distinct OpenAI-strict-schema incompatibility found live (via a
 * real generate_report tool call failing with errorCode INVALID_ARGS): in
 * `strict: true` structured outputs, OpenAI's structured-output machinery
 * requires every declared property to be PRESENT in every tool call — it
 * does not omit keys for fields the model leaves unset the way a normal
 * "optional" JSON object would. Instead it fills them with a literal `null`.
 * A Zod `.optional()` field only accepts `undefined`, not `null`, so every
 * "optional" argument in a strict tool schema was actually silently
 * rejecting the exact value OpenAI sends for "not set" — confirmed via the
 * chat_calls audit table showing `"subtitle":null,"highlight":null,...` in
 * the failed call's argsJson.
 *
 * optionalNullable() replaces bare `.optional()` for every tool argument:
 * it accepts EITHER undefined OR null from the wire, and normalizes both to
 * undefined for the handler, so handler code can keep writing
 * `if (args.foo) { ... }` without caring which "absent" spelling arrived.
 */
export function optionalNullable<T extends z.ZodTypeAny>(schema: T) {
  return schema
    .nullable()
    .optional()
    .transform((v) => (v == null ? undefined : v));
}

/**
 * Same OpenAI-null issue, for a DEFAULTED field: `z.string().default("x")`
 * only substitutes the default for `undefined`, not `null` — so
 * `defaultedNullable(z.string(), "x")` accepts either spelling of "not set"
 * and substitutes the default for both.
 */
export function defaultedNullable<T extends z.ZodTypeAny>(schema: T, fallback: z.infer<T>) {
  return schema
    .nullable()
    .optional()
    .transform((v) => (v == null ? fallback : v));
}

export const FilterEntry = z.object({
  key: z.string().max(60),
  value: z.union([z.string().max(200), z.number(), z.boolean()]),
});

export const FiltersArraySchema = defaultedNullable(z.array(FilterEntry).max(10), []);

export function filtersArrayToRecord(entries: Array<{ key: string; value: string | number | boolean }>): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const { key, value } of entries) {
    record[key] = value;
  }
  return record;
}
