/**
 * Same discipline as modelRegistryFieldNames.test.ts, applied to
 * tools/entityAllowlist.ts: every column referenced (firmField,
 * filterableColumns, summableColumns, groupableColumns, defaultSelect,
 * dateColumn) must be a real Prisma client field on the named model.
 */
import { describe, test, expect } from "bun:test";
import { Prisma } from "../../generated/erp-client/index.js";
import { ENTITY_ALLOWLIST } from "../../src/tools/entityAllowlist.js";
import { getModelPolicy } from "../../src/scope/modelRegistry.js";

function fieldNamesFor(modelName: string): Set<string> {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === modelName);
  if (!model) throw new Error(`Model "${modelName}" not found in DMMF.`);
  return new Set(model.fields.map((f) => f.name));
}

describe("entityAllowlist — every column is a real Prisma client field", () => {
  for (const [entityKey, config] of Object.entries(ENTITY_ALLOWLIST)) {
    const fields = fieldNamesFor(config.model);

    test(`${entityKey}.firmField ("${config.firmField}") matches modelRegistry.ts's field for ${config.model}`, () => {
      expect(fields.has(config.firmField)).toBe(true);
      const policy = getModelPolicy(config.model);
      // Must agree with modelRegistry.ts's own record for this model, not just be
      // A valid field — two independently-maintained tables should never silently diverge.
      if (policy.strategy === "direct") {
        expect(policy.field).toBeDefined();
        expect(config.firmField).toBe(policy.field as string);
      } else if (policy.strategy === "dual") {
        expect(policy.fields).toContain(config.firmField);
      }
    });

    test(`${entityKey}: all filterableColumns exist on ${config.model}`, () => {
      for (const col of Object.values(config.filterableColumns)) {
        expect(fields.has(col.column)).toBe(true);
      }
    });

    test(`${entityKey}: all summableColumns exist on ${config.model}`, () => {
      for (const col of config.summableColumns) {
        expect(fields.has(col)).toBe(true);
      }
    });

    test(`${entityKey}: all groupableColumns exist on ${config.model}`, () => {
      for (const col of config.groupableColumns) {
        expect(fields.has(col)).toBe(true);
      }
    });

    test(`${entityKey}: all defaultSelect columns exist on ${config.model}`, () => {
      for (const col of config.defaultSelect) {
        expect(fields.has(col)).toBe(true);
      }
    });

    if (config.dateColumn) {
      test(`${entityKey}: dateColumn exists on ${config.model}`, () => {
        expect(fields.has(config.dateColumn!)).toBe(true);
      });
    }
  }
});
