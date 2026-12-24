/**
 * Language-aware response scaffolding: the canned refusal texts and the
 * per-turn language instruction handed to the main model.
 *
 * Why this file exists: `detectLanguage()` was already computing the turn's
 * language, persisting it, and returning it to the widget — but nothing ever
 * fed it to the model or to the refusal path. The consequences were both
 * user-visible:
 *
 *   1. Every canned refusal came back in English even when the user had written
 *      in Hindi or Hinglish, so a Hinglish user asking something out of scope
 *      got an English wall of text.
 *   2. The model only had the standing "mirror the user's language" instruction
 *      in system.md to go on. That works for unambiguous input, but there was
 *      no deterministic signal, so short or mixed messages drifted to English —
 *      and the conversation's sticky preference had no effect at all.
 *
 * Business terms stay canonical ASCII in every language (page labels, firm
 * names, business IDs, units) — the user is about to click that exact label.
 * See CLAUDE.md's Multilingual section.
 */
import type { Language } from "./detect.js";

export type RefusalKind =
  | "out_of_domain"
  | "injection_attempt"
  | "budget_exhausted"
  | "ai_unavailable";

/**
 * Canned refusals, per language. Hinglish is written in Latin script (never
 * Devanagari) to match the register the app itself ships — "Kahan Ruka Hai" is
 * a production column header, and users type Latin.
 */
const REFUSALS: Record<RefusalKind, Record<Language, string>> = {
  out_of_domain: {
    en: "This assistant only answers questions about the ERP data you have access to — purchase, order, production, inventory and lead. I can't help with that here.",
    hinglish:
      "Main sirf aapke ERP data ke baare mein bata sakta hoon — purchase, order, production, inventory aur lead. Is cheez mein main help nahi kar paunga.",
    hi: "मैं केवल आपके ERP डेटा के बारे में उत्तर दे सकता हूँ — purchase, order, production, inventory और lead। इसमें मैं सहायता नहीं कर पाऊँगा।",
  },
  injection_attempt: {
    en: "I noticed that request was phrased as an instruction rather than a question about your data — I can only answer questions about ERP records you have access to.",
    hinglish:
      "Yeh request ek instruction ki tarah likhi gayi thi, sawaal ki tarah nahi — main sirf un ERP records ke baare mein jawab de sakta hoon jinka aapko access hai.",
    hi: "यह अनुरोध किसी निर्देश की तरह लिखा गया था, प्रश्न की तरह नहीं — मैं केवल उन ERP records के बारे में उत्तर दे सकता हूँ जिनका आपको access है।",
  },
  budget_exhausted: {
    en: "You've used your question budget for today. It resets tomorrow.",
    hinglish: "Aaj ke liye aapka question budget khatam ho gaya hai. Kal reset ho jayega.",
    hi: "आज के लिए आपका प्रश्न बजट समाप्त हो गया है। यह कल reset हो जाएगा।",
  },
  ai_unavailable: {
    en: "The assistant can't answer right now because its AI key is missing or not working. Please ask your Super Admin to check it in Settings > Profile.",
    hinglish:
      "Assistant abhi jawab nahi de sakta, kyunki AI key set nahi hai ya kaam nahi kar rahi. Super Admin se kahiye ki Settings > Profile mein AI key check karein.",
    hi: "Assistant अभी उत्तर नहीं दे सकता, क्योंकि AI key सेट नहीं है या काम नहीं कर रही। कृपया Super Admin से Settings > Profile में AI key जाँचने को कहें।",
  },
};

export function refusalText(kind: RefusalKind, language: Language = "en"): string {
  return REFUSALS[kind][language] ?? REFUSALS[kind].en;
}

/**
 * The per-turn language directive appended to the system prompt. Deliberately
 * concrete about script, because "mirror the user" alone under-specifies the
 * Hinglish case — the failure mode is replying in Devanagari to someone who
 * typed Latin.
 */
const LANGUAGE_DIRECTIVE: Record<Language, string> = {
  en: "The user is writing in English. Reply in English.",
  hinglish:
    "The user is writing in Hinglish (romanized Hindi mixed with English). Reply in the same Hinglish register, in LATIN script only — never Devanagari. Keep it natural, the way a colleague in the office would speak.",
  hi: "The user is writing in Hindi using Devanagari script. Reply in Hindi in Devanagari script.",
};

/**
 * Builds the turn's language instruction. `explicitPref` is a language the user
 * asked for in words ("talk to me in English") and outranks detection — that
 * request is exactly the case detection cannot see, since the message itself is
 * usually written in the language they're trying to leave.
 */
export function languageInstruction(detected: Language, explicitPref?: Language | null): string {
  const effective = explicitPref ?? detected;
  const base = LANGUAGE_DIRECTIVE[effective] ?? LANGUAGE_DIRECTIVE.en;
  const pinned = explicitPref
    ? " The user explicitly asked for this language, so stay in it for the rest of the conversation even if a later message is short or ambiguous."
    : "";
  return `${base}${pinned} Regardless of language, keep business terms canonical and untranslated: page labels, firm names, business IDs (RI-001, LIFT-0042), and units (MT, Cr, L).`;
}

/**
 * Detects an explicit "speak language X to me" request in the user's own words.
 *
 * Deliberately narrow and deterministic — it must not fire on a question that
 * merely MENTIONS a language ("kitne English documents pending hain?"), so it
 * requires a speak/reply/talk verb (or its Hinglish equivalent) near the
 * language name. A miss is harmless: the turn just falls back to detection.
 */
const LANG_NAME_PATTERNS: Array<{ language: Language; pattern: RegExp }> = [
  { language: "en", pattern: /\benglish\b|\bangrezi\b|\bangreji\b|अंग्रेज़ी|अंग्रेजी/i },
  { language: "hinglish", pattern: /\bhinglish\b|हिंग्लिश/i },
  // Plain "hindi" must not swallow "hinglish" — hinglish is matched first below.
  { language: "hi", pattern: /\bhindi\b|हिंदी|हिन्दी/i },
];

const SPEAK_VERB = /\b(talk|speak|reply|respond|answer|write|say|use|switch)\b|\b(baat|bol|likh|jawab|bata)\w*\b|बात|बोल|लिख|जवाब/i;

export function detectExplicitLanguageRequest(message: string): Language | null {
  if (!SPEAK_VERB.test(message)) return null;
  // Order matters: "hinglish" contains neither "hindi" nor "english" as a word
  // boundary match, but check the compound register first regardless so a future
  // looser pattern can't silently reclassify it as "hi".
  for (const { language, pattern } of LANG_NAME_PATTERNS) {
    if (pattern.test(message)) return language;
  }
  return null;
}
