/**
 * Regression test for a real bug caught during initial implementation:
 * modelRegistry.ts's `field` values were the @map'd DB COLUMN strings (e.g.
 * "Firm Name", "firm_name_match") instead of the Prisma CLIENT field names
 * (firmName, firmNameMatch) that applyFirmScope's `where` object must use.
 * Prisma validates `where` keys against the generated client schema, so this
 * class of mistake throws at query time, not at TypeScript build time —
 * exactly the "reviewable as a git diff" contract test CLAUDE.md calls for.
 *
 * This test asserts every `field`/`fields` value in MODEL_REGISTRY is a real
 * property on the corresponding Prisma model, by checking it against the
 * DMMF (Prisma's runtime model metadata) rather than against the vendored
 * .prisma text — so it catches drift even if someone edits the schema by hand.
 */
import { describe, test, expect } from "bun:test";
import { Prisma } from "../../generated/erp-client/index.js";
import { MODEL_REGISTRY } from "../../src/scope/modelRegistry.js";

function fieldNamesFor(modelName: string): Set<string> {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === modelName);
  if (!model) throw new Error(`Model "${modelName}" not found in DMMF — check spelling against prisma/erp.prisma.`);
  return new Set(model.fields.map((f) => f.name));
}

describe("modelRegistry field names must be real Prisma CLIENT fields, not @map DB columns", () => {
  for (const [modelName, policy] of Object.entries(MODEL_REGISTRY)) {
    // 'direct' means the field lives on THIS model. 'relation' means it lives on the
    // FINAL model after walking policy.path — checked by the separate path-walking
    // test below, not here, so this block must not conflate the two.
    if (policy.strategy === "direct") {
      test(`${modelName}.field ("${policy.field}") is a real client field on ${modelName} itself`, () => {
        const fields = fieldNamesFor(modelName);
        expect(fields.has(policy.field!)).toBe(true);
      });
    }

    if (policy.strategy === "dual") {
      test(`${modelName}.fields are both real client fields`, () => {
        const fields = fieldNamesFor(modelName);
        for (const f of policy.fields!) {
          expect(fields.has(f)).toBe(true);
        }
      });
    }

    if (policy.strategy === "relation") {
      test(`${modelName}.path relation fields exist on the model chain`, () => {
        let currentModel = modelName;
        for (const relationField of policy.path!) {
          const model = Prisma.dmmf.datamodel.models.find((m) => m.name === currentModel);
          expect(model).toBeDefined();
          const field = model!.fields.find((f) => f.name === relationField);
          expect(field).toBeDefined();
          expect(field!.kind).toBe("object"); // must be an actual relation, not a scalar
          currentModel = field!.type; // descend to the related model for the next hop
        }
        // After walking the whole path, the final model must actually have policy.field.
        const finalFields = fieldNamesFor(currentModel);
        expect(finalFields.has(policy.field!)).toBe(true);
      });
    }
  }

  test("no field value contains a space or an uppercase-led multi-word DB column string (the exact bug this test exists for)", () => {
    for (const [modelName, policy] of Object.entries(MODEL_REGISTRY)) {
      const values = [
        ...(policy.field ? [policy.field] : []),
        ...(policy.fields ?? []),
      ];
      for (const v of values) {
        expect(v.includes(" ")).toBe(false);
      }
    }
  });
});
