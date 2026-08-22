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

  // The homograph trap. "me", "do", "to", "the", "par", "ek" are Hindi function
  // words AND common English words. Counting them as ordinary Hinglish markers
  // made all of these read as Hinglish — including, absurdly, a request to be
  // spoken to in English. Guard both directions.
  describe("English/Hindi homographs must not flip plain English to Hinglish", () => {
    const plainEnglish = [
      "Show me the pending POs",
      "What do I need to do today?",
      "Give me a report on the top 5 bottlenecks",
      "Can you tell me the stock for Purab?",
      "I want to see all the payments due this week",
      "talk to me in english",
      "Who has write access on this portal?",
      "How many indents are pending?",
    ];
    for (const message of plainEnglish) {
      test(`"${message}" → en`, () => {
        expect(detectLanguage(message)).toBe("en");
      });
    }
  });

  // These previously scored zero markers and fell through to English, so a
  // Hinglish user got English answers and English canned refusals.
  describe("Hinglish carried by pronouns/verbs rather than question words", () => {
    const hinglish = [
      "Mujhe python me ek sorting function likh ke do",
      "mere liye ek list nikalo",
      "Kaise ho bhai",
      "yeh kaam kaun karega",
      "mujhe report chahiye",
      "PO ka status batao",
      "paisa kab aayega",
      "report banao",
    ];
    for (const message of hinglish) {
      test(`"${message}" → hinglish`, () => {
        expect(detectLanguage(message)).toBe("hinglish");
      });
    }
  });

  test("Devanagari always wins, even mixed with English", () => {
    expect(detectLanguage("purchase indent की स्थिति क्या है")).toBe("hi");
  });
});
