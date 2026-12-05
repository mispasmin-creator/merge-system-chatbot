"use client";
/**
 * Reference host integration for the ERP frontend (Next.js App Router).
 * Copy this file into master-system-frontend (e.g. components/ChatbotLoader.tsx) and render
 * <ChatbotLoader /> once in app/layout.tsx, inside <body>.
 *
 * It does exactly four things, matching the contract the widget expects:
 *   1. Injects the bootstrap script (id "passary-chat-bootstrap") only while a session token exists.
 *   2. Tells the widget when the route changes, so suggested prompts follow the current screen.
 *   3. Performs navigation when the widget asks for a deep link ("passary-chat:navigate").
 *   4. Removes the widget again when the user logs out.
 *
 * The widget reads the login token itself from storage (keys "passary_token" / "passary_user"),
 * so no token is ever passed through here.
 *
 * Required env var in the frontend:  NEXT_PUBLIC_CHATBOT_URL=https://chat.example.com
 * (the public URL of the chatbot service, without a trailing slash or /v1)
 */
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

const TOKEN_KEY = "passary_token";
const SCRIPT_ID = "passary-chat-bootstrap";
const CHATBOT_URL = (process.env.NEXT_PUBLIC_CHATBOT_URL ?? "").replace(/\/+$/, "");

// Pages where the widget must not appear (no session yet).
const HIDDEN_ON = [/^\/login/, /^\/forgot-password/];

type ChatWindow = Window & {
  __PASSARY_CHAT__?: { destroy: () => void };
  __PASSARY_CHAT_LOADING__?: boolean;
};

function hasSession(): boolean {
  try {
    return Boolean(localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY));
  } catch {
    return false;
  }
}

function removeWidget(): void {
  const w = window as ChatWindow;
  w.__PASSARY_CHAT__?.destroy();
  document.getElementById(SCRIPT_ID)?.remove();
  w.__PASSARY_CHAT_LOADING__ = false; // lets the bootstrap run again after the next login
}

function injectWidget(pathname: string): void {
  const w = window as ChatWindow;
  if (!CHATBOT_URL) {
    console.error("[ChatbotLoader] NEXT_PUBLIC_CHATBOT_URL is not set; the chat widget is disabled.");
    return;
  }
  if (document.getElementById(SCRIPT_ID) || w.__PASSARY_CHAT__) return;

  const script = document.createElement("script");
  script.id = SCRIPT_ID;
  script.type = "module";
  script.src = `${CHATBOT_URL}/embed/v1/widget.js`;
  script.dataset.apiBase = `${CHATBOT_URL}/v1`; // the widget appends /chat/stream etc.
  script.dataset.pathname = pathname;
  document.body.appendChild(script);
}

export default function ChatbotLoader() {
  const pathname = usePathname();
  const router = useRouter();

  // Mount/unmount the widget as the session and route change (covers login -> app and logout).
  useEffect(() => {
    const hidden = HIDDEN_ON.some((re) => re.test(pathname));
    if (!hidden && hasSession()) injectWidget(pathname);
    else removeWidget();
  }, [pathname]);

  // Keep the widget's idea of "where the user is" current (drives route-aware suggested prompts).
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("passary-chat:pathname-changed", { detail: { pathname } }));
  }, [pathname]);

  // The widget asks the host to navigate; the host decides how. Values are re-validated here
  // even though the widget and service both check them against an allow-list.
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const detail = (e as CustomEvent<{ system?: string; hashPath?: string }>).detail;
      const system = detail?.system ?? "";
      const hashPath = detail?.hashPath ?? "";
      if (!/^[a-z][a-z0-9-]*$/.test(system)) return;
      if (!/^[A-Za-z0-9/_\-.]*$/.test(hashPath)) return;
      router.push(`/${system}#${hashPath}`);
    };
    window.addEventListener("passary-chat:navigate", onNavigate);
    return () => window.removeEventListener("passary-chat:navigate", onNavigate);
  }, [router]);

  return null;
}
