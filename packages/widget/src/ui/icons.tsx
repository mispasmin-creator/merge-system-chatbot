/** Inline SVG only — no icon library (CLAUDE.md's bundle budget: lucide-react is ~500 icons of tree-shake risk). */

function svg(path: React.ReactNode) {
  return function Icon({ className }: { className?: string }) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
        {path}
      </svg>
    );
  };
}

/**
 * The Passary arch mark, traced from master-system-frontend/public/logo.png
 * (the same mark DashboardLayout.tsx:679 renders in the sidebar tile, there as
 * a PNG with `brightness-0 invert` to make it white).
 *
 * Inlined as a path rather than referencing /logo.png because the widget is
 * served from the CHATBOT origin, not the frontend's — an <img src> would be a
 * cross-origin request the host page's CSP may well block, and it would break
 * the "widget must never break the host page" rule for a decorative asset.
 * `currentColor` fill also gets us the white-on-green treatment for free,
 * without a filter hack.
 *
 * Geometry: an arch (outer curved top, square-ish inner cutout) with a notch
 * at the bottom-right of the inner counter — the shape is a stylized "n"/gate.
 */
export function PassaryMarkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" className={className} aria-hidden>
      <path
        fillRule="evenodd"
        d="M3.2 6.6C5.55 4.9 8.62 3.9 12 3.9s6.45 1 8.8 2.7v13.5h-8.6v-3.35h5.25V8.72C15.86 7.7 14.02 7.15 12 7.15S8.14 7.7 6.55 8.72V20.1H3.2V6.6Z"
      />
    </svg>
  );
}

export const ChatIcon = svg(
  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
);

export const CloseIcon = svg(
  <>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </>
);

export const SendIcon = svg(<path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" />);

export const StopIcon = svg(<rect x="6" y="6" width="12" height="12" rx="2" />);

export const NewChatIcon = svg(
  <>
    <path d="M12 5v14M5 12h14" />
  </>
);

export const HistoryIcon = svg(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 3" />
  </>
);

export const ExpandIcon = svg(
  <>
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </>
);

export const CollapseIcon = svg(
  <>
    <polyline points="4 14 10 14 10 20" />
    <polyline points="20 10 14 10 14 4" />
    <line x1="14" y1="10" x2="21" y2="3" />
    <line x1="10" y1="14" x2="3" y2="21" />
  </>
);

export const CopyIcon = svg(
  <>
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </>
);

export const ArrowUpRightIcon = svg(
  <>
    <line x1="7" y1="17" x2="17" y2="7" />
    <polyline points="7 7 17 7 17 17" />
  </>
);

export const ThumbsUpIcon = svg(<path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />);

export const ThumbsDownIcon = svg(<path d="M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />);

export const DownloadIcon = svg(
  <>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </>
);

export const FileTextIcon = svg(
  <>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
  </>
);
