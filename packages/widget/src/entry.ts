/**
 * Mount point: creates a host element + shadow root, injects tokens.css +
 * widget.css, and mounts the React app inside. Refuses to run twice and
 * never throws out to the host page (CLAUDE.md §A1.4: "the widget must
 * never break the host page").
 */
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import { App } from "./ui/App.js";
import tokensCss from "./styles/tokens.css?inline";
import widgetCss from "./styles/widget.css?inline";

declare global {
  interface Window {
    __PASSARY_CHAT__?: { destroy: () => void };
  }
}

/**
 * `document.currentScript` is ALWAYS null for module scripts, and this
 * module is furthermore loaded via a dynamic `import()` from the bootstrap
 * (see scripts/build-widget.mjs), which has no DOM script element of its own
 * at all — confirmed live: reading dataset off `document.currentScript` here
 * threw immediately in the browser. Config is instead passed as this
 * module's default-export argument, forwarded explicitly by the bootstrap
 * from ITS OWN dataset (the bootstrap script tag is real DOM, injected by
 * ChatbotLoader.tsx, so ITS dataset access is valid).
 */
export interface WidgetConfig {
  apiBase: string;
  pathname: string;
  previewMode?: boolean;
}

function mount(config: WidgetConfig) {
  if (window.__PASSARY_CHAT__) return; // refuse to run twice

  if (!config.apiBase) {
    // eslint-disable-next-line no-console
    console.error("[passary-chat] data-api-base is missing — widget will not mount.");
    return;
  }

  let currentPathname = config.pathname;
  const host = document.createElement("div");
  host.setAttribute("data-passary-chat-host", "");
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  const styleTokens = document.createElement("style");
  styleTokens.textContent = tokensCss;
  shadow.appendChild(styleTokens);

  const styleWidget = document.createElement("style");
  styleWidget.textContent = widgetCss;
  shadow.appendChild(styleWidget);

  const mountPoint = document.createElement("div");
  shadow.appendChild(mountPoint);

  const root = createRoot(mountPoint);
  root.render(
    createElement(App, {
      apiBase: config.apiBase,
      getPathname: () => currentPathname,
      previewMode: config.previewMode ?? false,
      destroySignal: { current: false },
    })
  );

  window.addEventListener("passary-chat:pathname-changed", (e) => {
    const detail = (e as CustomEvent<{ pathname: string }>).detail;
    if (detail?.pathname) currentPathname = detail.pathname;
  });

  window.__PASSARY_CHAT__ = {
    destroy: () => {
      root.unmount();
      host.remove();
      delete window.__PASSARY_CHAT__;
    },
  };
}

/**
 * Called by the bootstrap after it dynamically imports this chunk, with
 * config forwarded from the bootstrap script tag's own (real) dataset. Also
 * runs automatically off `window.name`-style globals for the standalone dev
 * harness, where there is no bootstrap at all — see dev/harness.tsx.
 */
export function mountWidget(config: WidgetConfig): void {
  try {
    mount(config);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[passary-chat] failed to mount:", err);
  }
}

// Auto-mount path for non-bootstrap contexts (e.g. this file loaded directly,
// as in the dev harness) — reads window.__PASSARY_CHAT_CONFIG__ if the loader
// set it, so the same entry point works both ways without two code paths.
const autoConfig = (window as unknown as { __PASSARY_CHAT_CONFIG__?: WidgetConfig }).__PASSARY_CHAT_CONFIG__;
if (autoConfig) {
  mountWidget(autoConfig);
}
