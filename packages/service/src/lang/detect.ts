/**
 * Deterministic, free language detection (CLAUDE.md §"Multilingual"). No i18n
 * infra exists in either source repo, but the app already speaks Hinglish in
 * shipped UI ("Kahan Ruka Hai" — systems/purchase/components/Dashboard.jsx:2721),
 * so this is the register users will actually type in.
 *
 * Two-tier marker design, and the tiers are the whole point:
 *
 *   STRONG markers are romanized Hindi words that are NOT English words
 *   ("kitna", "mujhe", "nikalo"). One is enough to call a message Hinglish.
 *
 *   WEAK markers are Hindi function words that are ALSO common English words —
 *   "me", "do", "to", "the", "par", "na", "ho", "ek". These cannot be counted
 *   like strong markers: doing so classified plain English ("Show me the
 *   pending POs", "What do I need to do today?", and even "talk to me in
 *   english") as Hinglish, which is a worse failure than the gap it fixed,
 *   because it makes the assistant answer English users in Hinglish. They only
 *   corroborate — they tip the result when strong evidence is thin AND English
 *   evidence is absent.
 */
export type Language = "en" | "hi" | "hinglish";

const DEVANAGARI_RANGE = /[ऀ-ॿ]/;

/**
 * Unambiguous romanized Hindi. None of these is an English word, so a single
 * hit is decisive. Seeded from the app's own shipped Hinglish strings plus
 * high-frequency question words, pronouns and verb stems.
 */
const STRONG_MARKERS = new Set([
  // question words
  "kitna", "kitne", "kitni", "kaha", "kahan", "kab", "kyu", "kyun", "kyon",
  "kaise", "kaisa", "kaisi", "kya", "kaun", "kaunsa", "konsa",
  // copula / negation / affirmation
  "hai", "hain", "hoga", "hogi", "hona", "tha", "thi", "nahi", "nahin", "haan",
  // pronouns & possessives
  "main", "mujhe", "mera", "meri", "mere", "hum", "humara", "hamara", "humein",
  "aapka", "aapko", "aapki", "tum", "tumhe", "tumhara", "uska", "unka", "unko",
  "iska", "inka", "yeh", "woh", "yahan", "wahan", "kisko", "kiska",
  // verbs (stems + frequent inflections)
  "karo", "karna", "karega", "karenge", "karke", "kiya", "batao", "bata",
  "bataye", "bataiye", "dedo", "dena", "diya", "lena", "liya", "likho",
  "likhna", "nikalo", "nikaal", "dikhao", "dikhaao", "dekho", "dekhna",
  "bhejo", "bhejna", "chahiye", "chahta", "chahte", "milega", "milegi",
  "mila", "milaa", "lagega", "lagta", "banao", "banana", "hogaya", "gaya",
  // shipped-UI vocabulary + domain nouns
  "ruka", "ruki", "atka", "atki", "aaya", "aayi", "aayegi", "aayega",
  "gaadi", "maal", "paisa", "paise", "kaam", "chalan", "bilty", "saamaan",
  // time, quantifiers, connectives
  "kal", "aaj", "abhi", "parso", "kuch", "sabhi", "koi", "bahut", "zyada",
  "thoda", "saara", "poora", "jaldi", "lekin", "phir", "aur", "bhai",
  "mein", "liye", "wala", "wali", "waale",
]);

/**
 * Hindi function words that are also English words. Corroborating evidence
 * only — never decisive on their own. See the file header.
 */
const WEAK_MARKERS = new Set([
  "me", "do", "to", "toh", "the", "par", "pe", "na", "ho", "ek", "se", "ka",
  "ki", "ke", "ko", "ya", "bhi", "kam", "sab", "wo", "ye", "aap", "teen",
]);

const ENGLISH_STOPWORDS = new Set([
  "the", "is", "are", "was", "were", "what", "when", "where", "how", "many",
  "much", "show", "list", "give", "please", "for", "of", "in", "on", "to",
  "me", "my", "i", "you", "your", "and", "a", "an", "can", "need", "want",
  "all", "this", "that", "it", "do", "does", "did", "have", "has", "with",
  "about", "from", "any", "which", "who", "there", "be", "will", "would",
]);

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+/g) ?? [];
}

export function detectLanguage(text: string, fallback: Language = "en"): Language {
  if (DEVANAGARI_RANGE.test(text)) return "hi";

  const tokens = tokenize(text);
  if (tokens.length === 0) return fallback;

  let strong = 0;
  let weak = 0;
  let english = 0;
  for (const t of tokens) {
    if (STRONG_MARKERS.has(t)) strong++;
    // A token that is both a weak marker and an English stopword ("to", "the",
    // "do", "me") counts on BOTH sides — that is exactly what makes it weak.
    if (WEAK_MARKERS.has(t)) weak++;
    if (ENGLISH_STOPWORDS.has(t)) english++;
  }

  // Any unambiguous Hindi word settles it. This is the common case for real
  // Hinglish ("kitna pending hai", "gaadi kab aayegi", "mujhe report chahiye").
  if (strong > 0) return "hinglish";

  // No unambiguous Hindi. Weak markers alone may only tip the balance when
  // there is NO English stopword evidence at all — otherwise "Show me the
  // pending POs" (weak: me, the / english: show, me, the) would read Hinglish.
  if (weak >= 2 && english === 0) return "hinglish";

  // Enough tokens to trust as English; otherwise keep the conversation's sticky
  // preference, since a 1–2 word message carries too little signal to switch on.
  return tokens.length >= 3 ? "en" : fallback;
}
