import { test, expect, describe } from "bun:test";
import {
  refusalText,
  languageInstruction,
  detectExplicitLanguageRequest,
} from "../../../src/lang/respond.js";

describe("refusalText", () => {
  test("returns the language-appropriate refusal, not always English", () => {
    // The bug this guards: refusals used to be a hardcoded English map, so a
    // Hinglish user got an English wall of text.
    expect(refusalText("out_of_domain", "en")).toContain("This assistant only answers");
    expect(refusalText("out_of_domain", "hinglish")).toContain("Main sirf aapke ERP data");
    expect(refusalText("out_of_domain", "hi")).toContain("मैं केवल आपके ERP डेटा");
  });

  test("Hinglish refusals stay in Latin script — never Devanagari", () => {
    for (const kind of ["out_of_domain", "injection_attempt", "budget_exhausted"] as const) {
      expect(refusalText(kind, "hinglish")).not.toMatch(/[ऀ-ॿ]/);
    }
  });

  test("Hindi refusals do use Devanagari", () => {
    for (const kind of ["out_of_domain", "injection_attempt", "budget_exhausted"] as const) {
      expect(refusalText(kind, "hi")).toMatch(/[ऀ-ॿ]/);
    }
  });

  test("every kind has copy in every language", () => {
    for (const kind of ["out_of_domain", "injection_attempt", "budget_exhausted"] as const) {
      for (const lang of ["en", "hi", "hinglish"] as const) {
        expect(refusalText(kind, lang).length).toBeGreaterThan(20);
      }
    }
  });

  test("defaults to English when no language is given", () => {
    expect(refusalText("budget_exhausted")).toBe(refusalText("budget_exhausted", "en"));
  });
});

describe("detectExplicitLanguageRequest", () => {
  test("catches direct English requests", () => {
    expect(detectExplicitLanguageRequest("talk to me in english")).toBe("en");
    expect(detectExplicitLanguageRequest("Please reply in English")).toBe("en");
    expect(detectExplicitLanguageRequest("answer in angrezi")).toBe("en");
  });

  test("catches Hindi and Hinglish requests, including Hinglish-phrased ones", () => {
    expect(detectExplicitLanguageRequest("hindi me baat karo")).toBe("hi");
    expect(detectExplicitLanguageRequest("hinglish me jawab do")).toBe("hinglish");
    expect(detectExplicitLanguageRequest("मुझसे हिंदी में बात करो")).toBe("hi");
  });

  test("'hinglish' is never mis-resolved to 'hi'", () => {
    // "hinglish" contains no \bhindi\b match, but assert it explicitly so a
    // future looser pattern can't silently reclassify the compound register.
    expect(detectExplicitLanguageRequest("reply in hinglish")).toBe("hinglish");
  });

  test("does NOT fire on a question that merely mentions a language", () => {
    // This is the important negative: firing here would pin the conversation's
    // language off a data question, which is worse than missing the request.
    expect(detectExplicitLanguageRequest("kitne english documents pending hain?")).toBeNull();
    expect(detectExplicitLanguageRequest("how many indents are pending?")).toBeNull();
    expect(detectExplicitLanguageRequest("kahan ruka hai")).toBeNull();
  });

  test("does not fire on a speak verb with no language named", () => {
    expect(detectExplicitLanguageRequest("tell me what is pending")).toBeNull();
  });
});

describe("languageInstruction", () => {
  test("names the detected language and its script", () => {
    expect(languageInstruction("en")).toContain("English");
    expect(languageInstruction("hinglish")).toContain("LATIN script only");
    expect(languageInstruction("hi")).toContain("Devanagari");
  });

  test("an explicit pin overrides detection", () => {
    // The user typed Hinglish to ASK for English — detection sees hinglish, the
    // pin must win, which is the whole reason the pin exists.
    const instruction = languageInstruction("hinglish", "en");
    expect(instruction).toContain("English");
    expect(instruction).not.toContain("LATIN script only");
    expect(instruction).toContain("explicitly asked");
  });

  test("without a pin, no stay-in-this-language clause is added", () => {
    expect(languageInstruction("hinglish")).not.toContain("explicitly asked");
  });

  test("always carries the canonical-business-terms rule", () => {
    for (const lang of ["en", "hi", "hinglish"] as const) {
      expect(languageInstruction(lang)).toContain("canonical");
      expect(languageInstruction(lang)).toContain("RI-001");
    }
  });
});
