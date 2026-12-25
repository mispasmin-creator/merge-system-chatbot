/**
 * Where the user dragged the assistant button to, and where the panel opens from there.
 * `null` position = never moved, so the stylesheet's own bottom-right placement applies.
 */
import type { CSSProperties } from "react";

/** Distance of the button from the viewport's right and bottom edges, in px. */
export interface FabPosition {
  right: number;
  bottom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

const KEY = "passary_chat_fab_position";
const EDGE = 8;
const GAP = 14;
const MIN_PANEL_HEIGHT = 420;
/** Below this width the panel is near-fullscreen (widget.css), so nothing is repositioned. */
export const MOBILE_MAX = 767;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

export function clampPosition(pos: FabPosition, fabSize: number, view: Viewport): FabPosition {
  return {
    right: clamp(pos.right, EDGE, view.width - fabSize - EDGE),
    bottom: clamp(pos.bottom, EDGE, view.height - fabSize - EDGE),
  };
}

export function panelStyle(pos: FabPosition | null, wide: boolean, fabSize: number, view: Viewport): CSSProperties | undefined {
  if (!pos || view.width <= MOBILE_MAX) return undefined;

  const width = Math.min(wide ? 680 : 380, view.width - EDGE * 2);
  const maxHeight = wide ? 820 : 620;
  const fabLeft = view.width - pos.right - fabSize;
  const fabTop = view.height - pos.bottom - fabSize;
  const onRightHalf = fabLeft + fabSize / 2 > view.width / 2;

  const above = fabTop - GAP - EDGE;
  const below = pos.bottom - GAP - EDGE;

  let left = onRightHalf ? fabLeft + fabSize - width : fabLeft;
  let height: number;
  let top: number;

  if (above >= MIN_PANEL_HEIGHT || below >= MIN_PANEL_HEIGHT) {
    const openAbove = above >= MIN_PANEL_HEIGHT;
    height = Math.min(maxHeight, openAbove ? above : below);
    top = openAbove ? fabTop - GAP - height : fabTop + fabSize + GAP;
  } else {
    // Button is mid-screen on a short window: open beside it instead.
    height = Math.min(maxHeight, view.height - EDGE * 2);
    top = clamp(fabTop + fabSize / 2 - height / 2, EDGE, view.height - height - EDGE);
    left = onRightHalf ? fabLeft - GAP - width : fabLeft + fabSize + GAP;
  }

  // Anchored by right/bottom: the widget host (contain: layout, pinned to the viewport's
  // bottom-right corner) is what fixed children are positioned against, so left/top would be off-screen.
  return {
    right: view.width - clamp(left, EDGE, view.width - width - EDGE) - width,
    bottom: view.height - top - height,
    left: "auto",
    top: "auto",
    width,
    height,
  };
}

export function loadFabPosition(): FabPosition | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as FabPosition | null;
    return value && Number.isFinite(value.right) && Number.isFinite(value.bottom) ? value : null;
  } catch {
    return null;
  }
}

export function saveFabPosition(pos: FabPosition): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(pos));
  } catch {
    // Storage blocked: the button still moves, it just isn't remembered.
  }
}
