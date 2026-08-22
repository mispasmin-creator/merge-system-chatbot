import { describe, test, expect } from "bun:test";
import { detectLanguage } from "../../../src/lang/detect.js";

describe("detectLanguage", () => {
  test("Devanagari text is always hi, regardless of content", () => {
    expect(detectLanguage("मेरा इंडेंट कहां रुका है")).toBe("hi");
  });

  test("plain English is en", () => {
    expect(detectLanguage("What is the status of my purchase order?")).toBe("en");
  });

  test("shipped app Hinglish strings are detected as hinglish", () => {
    // These are REAL strings shipped in the frontend (Dashboard.jsx:2721, :2881, :2507)
    expect(detectLanguage("Kahan Ruka Hai")).toBe("hinglish");
    expect(detectLanguage("Koi party nahi mili")).toBe("hinglish");
  });

  test("common Hinglish questions route correctly", () => {
    expect(detectLanguage("kitna pending hai purchase me")).toBe("hinglish");
    expect(detectLanguage("gaadi kab aayegi")).toBe("hinglish");
    expect(detectLanguage("mera indent kahan atka hai")).toBe("hinglish");
  });

  test("short/ambiguous input falls back to the conversation's sticky preference", () => {
    expect(detectLanguage("ok", "hinglish")).toBe("hinglish");
    expect(detectLanguage("hi", "en")).toBe("en");
  });

  test("empty string falls back", () => {
    expect(detectLanguage("", "hinglish")).toBe("hinglish");
  });
});
