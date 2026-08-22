import { describe, test, expect } from "bun:test";
import { HighlightStyle } from "../src/spec/schema.js";
import { HIGHLIGHT_COLORS } from "../src/chrome/theme.js";

describe("HIGHLIGHT_COLORS covers every HighlightStyle enum value", () => {
  for (const style of HighlightStyle.options) {
    test(`"${style}" has a color entry`, () => {
      expect(HIGHLIGHT_COLORS[style as keyof typeof HIGHLIGHT_COLORS]).toBeDefined();
    });
  }
});
