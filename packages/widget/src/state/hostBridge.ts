/**
 * Reads auth state directly from the host page's storage — never from a
 * token snapshot passed at mount time (CLAUDE.md §A2: "Passing a token
 * snapshot would go stale... and would leak into the network log / referrer").
 * Exact key names and lookup order match master-system-frontend/lib/auth.ts's
 * getStoredUser().
 *
 * In the ERP the access token is an HttpOnly cookie that no script can read: requests go through
 * the ERP's own /api/chatbot proxy and the browser attaches the cookie. The signed-in user's
 * details (passary_user) are what tell the widget a session exists. A token in storage is only
 * used by the local test page (dev/harness.ts), which talks to the service directly.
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

/** True while someone is signed in to the ERP (or a test token is stored). */
export function hasSession(): boolean {
  return Boolean(getToken() || getStoredUser());
}

/**
 * Headers for every request to the service. X-Passary-Chat is required when the cookie is the
 * credential (see the service's auth/requireAuth.ts); Authorization is added only for a test token.
 */
export function authHeaders(): Record<string, string> {
  const token = getToken();
  return { "X-Passary-Chat": "1", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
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
    if (!hasSession()) {
      stopped = true;
      onLost();
    }
  };
  const interval = setInterval(check, 5000);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === TOKEN_KEY || e.key === USER_KEY) check();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    stopped = true;
    clearInterval(interval);
    window.removeEventListener("storage", onStorage);
  };
}
