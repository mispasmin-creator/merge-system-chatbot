/**
 * Reads auth state directly from the host page's storage — never from a
 * token snapshot passed at mount time (CLAUDE.md §A2: "Passing a token
 * snapshot would go stale... and would leak into the network log / referrer").
 * Exact key names and lookup order match master-system-frontend/lib/auth.ts's
 * getToken()/getStoredUser() — that file added a "Remember me" login option
 * (unchecked → session lives in sessionStorage instead of localStorage), so
 * this must check localStorage FIRST, then fall back to sessionStorage, or a
 * user who unchecked "remember me" would see the widget as permanently
 * logged out even while genuinely authenticated.
 */

const TOKEN_KEY = "passary_token";
const USER_KEY = "passary_user";

export interface HostUser {
  id: number;
  username: string;
  role: string;
  page_access: string | null;
  firm_name: string;
  last_login: string | null;
  name?: string | null;
  is_active?: boolean;
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): HostUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export interface NavigatePayload {
  system: string;
  hashPath: string;
}

/** Dispatches the navigate event the host's ChatbotLoader listens for. */
export function requestNavigate(payload: NavigatePayload): void {
  window.dispatchEvent(new CustomEvent("passary-chat:navigate", { detail: payload }));
}

/**
 * Polls for session loss (same-tab localStorage.removeItem fires no `storage`
 * event — CLAUDE.md §A2) and also listens for the cross-tab `storage` event.
 * Calls `onLost` once, then stops. Returns a cleanup function.
 */
export function watchSessionLoss(onLost: () => void): () => void {
  let stopped = false;
  const check = () => {
    if (stopped) return;
    if (!getToken()) {
      stopped = true;
      onLost();
    }
  };
  const interval = setInterval(check, 5000);
  const onStorage = (e: StorageEvent) => {
    if (e.key === TOKEN_KEY) check();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    stopped = true;
    clearInterval(interval);
    window.removeEventListener("storage", onStorage);
  };
}
