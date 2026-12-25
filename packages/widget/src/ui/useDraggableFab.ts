import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { clampPosition, loadFabPosition, saveFabPosition, type FabPosition } from "../state/fabPosition.js";

/** Pointer travel under this many px is still a click, not a drag. */
const DRAG_THRESHOLD = 5;
const DEFAULT_FAB_SIZE = 56;

const viewport = () => ({ width: document.documentElement.clientWidth, height: window.innerHeight });

export function useDraggableFab() {
  const [saved, setSaved] = useState<FabPosition | null>(loadFabPosition);
  const [view, setView] = useState(viewport);
  const [fabSize, setFabSize] = useState(DEFAULT_FAB_SIZE);
  const drag = useRef<{ x: number; y: number; right: number; bottom: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    const onResize = () => setView(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Clamped on every render, so a smaller window never hides the button.
  const position = saved ? clampPosition(saved, fabSize, view) : null;

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const size = e.currentTarget.offsetWidth;
      const { width, height } = viewport();
      setFabSize(size);
      suppressClick.current = false;
      drag.current = {
        x: e.clientX,
        y: e.clientY,
        // Centre-based, so the hover scale doesn't shift the start point.
        right: width - (rect.left + rect.width / 2) - size / 2,
        bottom: height - (rect.top + rect.height / 2) - size / 2,
        moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const start = drag.current;
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      start.moved = true;
      setSaved(clampPosition({ right: start.right - dx, bottom: start.bottom - dy }, e.currentTarget.offsetWidth, viewport()));
    },
    onPointerUp: () => {
      if (drag.current?.moved) {
        suppressClick.current = true;
        setSaved((pos) => {
          if (pos) saveFabPosition(pos);
          return pos;
        });
      }
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
    /** True when this click is only the tail end of a drag. */
    consumeClick: (e: MouseEvent) => {
      const wasDrag = suppressClick.current && e.detail !== 0; // detail 0 = keyboard
      suppressClick.current = false;
      return wasDrag;
    },
  };

  return { position, view, fabSize, handlers };
}
