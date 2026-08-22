/**
 * localStorage for SHELL PREFERENCES ONLY — never conversation transcripts
 * (CLAUDE.md §"Repository layout": "shell prefs ONLY, never transcripts").
 * Transcripts live server-side; losing them on a browser storage clear is
 * fine, but a client-only-stored transcript would be a permission-scoped
 * leak vector sitting in plain localStorage.
 */

const WIDE_KEY = "passary_chat_wide";
const FIRST_VISIT_KEY = "passary_chat_first_visit_done";

export function getWidePref(): boolean {
  try {
    return localStorage.getItem(WIDE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setWidePref(wide: boolean): void {
  try {
    localStorage.setItem(WIDE_KEY, wide ? "1" : "0");
  } catch {
    /* storage unavailable — non-fatal, the preference just won't persist */
  }
}

export function isFirstVisitEver(): boolean {
  try {
    return localStorage.getItem(FIRST_VISIT_KEY) !== "1";
  } catch {
    return false;
  }
}

export function markFirstVisitDone(): void {
  try {
    localStorage.setItem(FIRST_VISIT_KEY, "1");
  } catch {
    /* non-fatal */
  }
}
