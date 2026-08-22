import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";

/**
 * Lazily imported (see MessageList.tsx's dynamic import) — this whole module
 * is its own chunk so the eager bundle stays under budget. Allow-list
 * renderers only, NO rehype-raw (never render model-produced HTML — CLAUDE.md
 * §A3.4: "a stray javascript: from a prompt-injected ERP field is the
 * realistic threat").
 */
const ALLOWED_COMPONENTS: Partial<Components> = {
  a: ({ href, children }) => {
    const safe = typeof href === "string" && /^https?:\/\//i.test(href);
    if (!safe) return <span>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  // Everything else (p, strong, em, ul, ol, li, code, pre, table, thead, tbody,
  // tr, th, td, blockquote, hr, h3, h4) uses react-markdown's default renderer,
  // which only ever emits the tags react-markdown itself controls — safe
  // because we never enable rehype-raw.
  script: () => null,
  iframe: () => null,
  img: () => null, // ERP report data has no business embedding images inline in chat prose
};

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={ALLOWED_COMPONENTS}>
      {text}
    </ReactMarkdown>
  );
}

export default Markdown;
