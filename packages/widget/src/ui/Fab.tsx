import { useEffect, useState } from "react";
import { CloseIcon, PassaryMarkIcon } from "./icons.js";
import { isFirstVisitEver, markFirstVisitDone } from "../state/persist.js";

export interface FabProps {
  open: boolean;
  hasUnread: boolean;
  onToggle: () => void;
}

export function Fab({ open, hasUnread, onToggle }: FabProps) {
  const [showFirstVisitPulse, setShowFirstVisitPulse] = useState(false);

  useEffect(() => {
    if (isFirstVisitEver()) {
      setShowFirstVisitPulse(true);
      markFirstVisitDone();
      const t = setTimeout(() => setShowFirstVisitPulse(false), 3000);
      return () => clearTimeout(t);
    }
  }, []);

  return (
    <button
      type="button"
      className="fab"
      data-open={open}
      onClick={onToggle}
      aria-label={open ? "Close assistant" : "Open assistant"}
      aria-expanded={open}
      style={showFirstVisitPulse ? { animation: "passary-pulse 1.2s ease 2" } : undefined}
    >
      {open ? <CloseIcon /> : <PassaryMarkIcon className="fab-mark" />}
      {!open && hasUnread ? <span className="fab-dot" aria-hidden /> : null}
    </button>
  );
}
