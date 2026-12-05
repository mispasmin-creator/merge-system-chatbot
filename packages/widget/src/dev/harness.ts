import type { WidgetConfig } from "../entry.js";

const config: WidgetConfig = {
  apiBase: new URLSearchParams(window.location.search).get("apiBase") ?? "http://localhost:5100/v1",
  pathname: window.location.pathname,
  // Preview (send disabled) only while no test token is stored. After setting passary_token in
  // localStorage (see README "Try the widget"), reload and the page behaves like the signed-in ERP.
  previewMode: !(localStorage.getItem("passary_token") || sessionStorage.getItem("passary_token")),
};

(window as Window & { __PASSARY_CHAT_CONFIG__?: WidgetConfig }).__PASSARY_CHAT_CONFIG__ = config;
await import("../entry.js");
