/**
 * An in-shadow toast. Necessary because the host's <Toaster> (sonner) is
 * mounted on exactly one route (app/order/page.tsx:139) — toast() from a
 * global widget would silently no-op on 11 of 12 routes (CLAUDE.md §A3.10).
 * Also means zero dependency on sonner.
 */
export function Notice({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="notice" role="status">
      {text}
    </div>
  );
}
