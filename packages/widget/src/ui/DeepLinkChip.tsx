import { ArrowUpRightIcon } from "./icons.js";
import { isValidDeepLink } from "../lib/deeplink.js";
import { requestNavigate } from "../state/hostBridge.js";

export interface DeepLinkChipProps {
  system: string;
  hashPath: string;
  label: string;
}

/**
 * Renders inert text if the link fails the widget's own allow-list check —
 * a hallucinated or ERP-field-injected link must never become a navigation
 * primitive (CLAUDE.md §A3.9). This is the widget's OWN validation, on top
 * of the server's build_deeplink tool already validating the same thing.
 */
export function DeepLinkChip({ system, hashPath, label }: DeepLinkChipProps) {
  const valid = isValidDeepLink(system, hashPath);
  if (!valid) {
    return <span style={{ fontSize: 12, color: "var(--c-muted-foreground)" }}>{label}</span>;
  }
  return (
    <button type="button" className="deeplink-chip" onClick={() => requestNavigate({ system, hashPath })}>
      {label}
      <ArrowUpRightIcon />
    </button>
  );
}
