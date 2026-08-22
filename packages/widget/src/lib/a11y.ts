/**
 * Focus management WITHOUT trapping — the user must be able to read the host
 * page while the panel is open (CLAUDE.md §A4), unlike the host's own Sheet
 * primitive which traps focus and locks body scroll. This is exactly why the
 * widget renders a plain fixed panel instead of reusing that component.
 */

/** Moves focus to the composer without stealing it from the host page on every re-render. */
export function focusComposerOnce(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  // Only move focus if nothing else on the page currently holds it purposefully —
  // a naive unconditional focus() would yank focus away from host page interactions.
  if (document.activeElement === document.body || document.activeElement == null) {
    el.focus();
  }
}

/** ARIA live region announcer for streaming tokens — screen readers get periodic updates, not a flood per token. */
export class LiveAnnouncer {
  private el: HTMLElement;
  private pending = "";
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(root: ShadowRoot | Document) {
    const existing = root.querySelector<HTMLElement>("[data-passary-live-region]");
    if (existing) {
      this.el = existing;
    } else {
      this.el = document.createElement("div");
      this.el.setAttribute("data-passary-live-region", "");
      this.el.setAttribute("role", "status");
      this.el.setAttribute("aria-live", "polite");
      this.el.style.position = "absolute";
      this.el.style.width = "1px";
      this.el.style.height = "1px";
      this.el.style.overflow = "hidden";
      this.el.style.clipPath = "inset(50%)";
      root.appendChild(this.el);
    }
  }

  /** Batches rapid token updates into one announcement every ~800ms rather than per-token. */
  announceStreaming(fullTextSoFar: string): void {
    this.pending = fullTextSoFar;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.el.textContent = this.pending;
      this.timer = null;
    }, 800);
  }

  announceFinal(text: string): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.el.textContent = text;
  }
}
