"use client";
/**
 * Loads the chat assistant on signed-in ERP pages. Rendered once in app/layout.tsx.
 * Master copy: merge-system-chatbot/packages/widget/host-integration/ChatbotLoader.tsx.
 *
 * Everything goes through this app's own /api/chatbot/* address (rewritten to CHATBOT_URL in
 * next.config.ts), so the browser sends the HttpOnly login cookie itself and proxy.ts renews an
 * expired access token, exactly as for the rest of the API. No token is handled here.
 *
 * The assistant is off unless CHATBOT_URL is set when the frontend is built/started.
 */
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

const ENABLED = process.env.NEXT_PUBLIC_CHATBOT_ENABLED === "1";
const CHATBOT_BASE = "/api/chatbot";
const USER_KEY = "passary_user";
const SCRIPT_ID = "passary-chat-bootstrap";

type ChatWindow = Window & {
  __PASSARY_CHAT__?: { destroy: () => void };
  __PASSARY_CHAT_LOADING__?: boolean;
};

function hasSession(): boolean {
  try {
    return Boolean(localStorage.getItem(USER_KEY));
  } catch {
    return false;
  }
}

function removeWidget(): void {
  const w = window as ChatWindow;
  document.getElementById(SCRIPT_ID)?.remove();
  w.__PASSARY_CHAT__?.destroy();
  w.__PASSARY_CHAT_LOADING__ = false; // lets the bootstrap run again after the next login
}

function injectWidget(pathname: string): void {
  if (document.getElementById(SCRIPT_ID)) return;
  const script = document.createElement("script");
  script.id = SCRIPT_ID;
  script.type = "module";
  // A module URL runs only once per page load, so each sign-in needs its own URL.
  script.src = `${CHATBOT_BASE}/embed/v1/widget.js?t=${Date.now()}`;
  script.dataset.apiBase = `${CHATBOT_BASE}/v1`;
  script.dataset.pathname = pathname;
  document.body.appendChild(script);
}

export default function ChatbotLoader() {
  const pathname = usePathname();
  const router = useRouter();

  // "/" is the login page. Mount after sign-in, remove on sign-out.
  useEffect(() => {
    if (!ENABLED) return;
    if (pathname !== "/" && hasSession()) injectWidget(pathname);
    else removeWidget();
    // Suggested prompts follow the page the user is on.
    window.dispatchEvent(new CustomEvent("passary-chat:pathname-changed", { detail: { pathname } }));
  }, [pathname]);

  // The widget may ask to open a page. Values are checked again here before navigating.
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const { system = "", hashPath = "" } =
        (e as CustomEvent<{ system?: string; hashPath?: string }>).detail ?? {};
      if (!/^[a-z][a-z0-9-]*$/.test(system)) return;
      if (!/^(\/[A-Za-z0-9_-]+)*\/?$/.test(hashPath)) return;
      router.push(`/${system}${hashPath}`);
    };
    window.addEventListener("passary-chat:navigate", onNavigate);
    return () => window.removeEventListener("passary-chat:navigate", onNavigate);
  }, [router]);

  return null;
}
