import { useEffect, useState } from "react";
import { CloseIcon, PassaryMarkIcon } from "./icons.js";
import { isFirstVisitEver, markFirstVisitDone } from "../state/persist.js";
import { MOBILE_MAX } from "../state/fabPosition.js";
import type { useDraggableFab } from "./useDraggableFab.js";

export interface FabProps {
  open: boolean;
  hasUnread: boolean;
  onToggle: () => void;
  drag: ReturnType<typeof useDraggableFab>;
}

export function Fab({ open, hasUnread, onToggle, drag }: FabProps) {
  const [showFirstVisitPulse, setShowFirstVisitPulse] = useState(false);

  useEffect(() => {
    if (isFirstVisitEver()) {
      setShowFirstVisitPulse(true);
      markFirstVisitDone();
      const t = setTimeout(() => setShowFirstVisitPulse(false), 3000);
      return () => clearTimeout(t);
    }
  }, []);

  const { consumeClick, ...dragHandlers } = drag.handlers;
  // On mobile the open panel fills the screen, so the close button stays in its usual corner.
  const position = open && drag.view.width <= MOBILE_MAX ? null : drag.position;

  return (
    <button
      type="button"
      className="fab"
      data-open={open}
      onClick={(e) => {
        if (!consumeClick(e)) onToggle();
      }}
      {...dragHandlers}
      aria-label={open ? "Close assistant" : "Open assistant"}
      aria-expanded={open}
      style={{ ...position, ...(showFirstVisitPulse ? { animation: "passary-pulse 1.2s ease 2" } : null) }}
    >
      {open ? <CloseIcon /> : <PassaryMarkIcon className="fab-mark" />}
      {!open && hasUnread ? <span className="fab-dot" aria-hidden /> : null}
    </button>
  );
}
