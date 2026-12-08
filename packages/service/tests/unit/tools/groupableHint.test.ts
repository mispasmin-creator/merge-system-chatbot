import { describe, expect, test } from "bun:test";
import { ENTITY_ALLOWLIST, entitiesGroupableBy, groupableErrorMessage } from "../../../src/tools/entityAllowlist.js";

describe("groupable-column hints", () => {
  test("vendorName on purchase_indent points to purchase_lift (the real vendor field)", () => {
    const msg = groupableErrorMessage("purchase_indent", "vendorName", ENTITY_ALLOWLIST.purchase_indent!);
    expect(msg).toContain("not a groupable column for purchase_indent");
    expect(msg).toContain("material, priority, typeOfIndent");
    expect(msg).toContain("purchase_lift");
    expect(msg).toContain("do not substitute");
  });

  test("same-system entities are preferred over other systems", () => {
    expect(entitiesGroupableBy("vendorName", "purchase")).toEqual(["purchase_lift"]);
  });

  test("a column no entity supports gets an explicit limitation message, not an invented entity", () => {
    const msg = groupableErrorMessage("purchase_indent", "madeUpColumn", ENTITY_ALLOWLIST.purchase_indent!);
    expect(msg).toContain("No entity supports grouping by");
    expect(msg).not.toContain("IS available on");
  });
});
