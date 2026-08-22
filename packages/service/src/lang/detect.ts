/**
 * Deterministic, free language detection (CLAUDE.md §"Multilingual"). No i18n
 * infra exists in either source repo, but the app already speaks Hinglish in
 * shipped UI ("Kahan Ruka Hai" — systems/purchase/components/Dashboard.jsx:2721),
 * so this is the register users will actually type in.
 */
export type Language = "en" | "hi" | "hinglish";

const DEVANAGARI_RANGE = /[ऀ-ॿ]/;

// Head-of-distribution romanized Hindi markers, seeded from the app's own
// shipped Hinglish strings plus obvious high-frequency verbs/question-words.
const HINGLISH_MARKERS = [
  "kitna", "kitne", "kaha", "kahan", "kab", "kyu", "kyun", "kaise", "hai", "hain",
  "nahi", "nahin", "ruka", "ruki", "atka", "atki", "aaya", "aayegi", "aayega",
  "gaadi", "maal", "bhej", "chahiye", "batao", "karo", "wala", "hua", "kaun",
  "mera", "humara", "paisa", "kal", "aaj", "abhi", "kuch", "sab", "koi", "milaa",
];

const ENGLISH_STOPWORDS = [
  "the", "is", "are", "was", "were", "what", "when", "where", "how", "many",
  "much", "show", "list", "give", "please", "for", "of", "in", "on", "to",
];

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+/g) ?? [];
}

export function detectLanguage(text: string, fallback: Language = "en"): Language {
  if (DEVANAGARI_RANGE.test(text)) return "hi";

  const tokens = tokenize(text);
  if (tokens.length === 0) return fallback;

  const hinglishHits = tokens.filter((t) => HINGLISH_MARKERS.includes(t)).length;
  const englishHits = tokens.filter((t) => ENGLISH_STOPWORDS.includes(t)).length;

  if (hinglishHits === 0) {
    // No romanized-Hindi markers at all — trust English if there's enough signal,
    // otherwise stay with the conversation's sticky preference (ambiguous/short input).
    return tokens.length >= 3 ? "en" : fallback;
  }

  // Any Hinglish marker present at all tips it to hinglish — mixed English+Hindi
  // register is the norm this app's users actually type in, not the exception.
  return hinglishHits >= 1 && hinglishHits >= englishHits * 0.3 ? "hinglish" : "en";
}
