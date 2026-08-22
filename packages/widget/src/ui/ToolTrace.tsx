import type { ToolTraceEntry } from "../state/store.js";

/**
 * The widget MUST NOT construct labels from raw tool names or echo tool
 * arguments (CLAUDE.md §A3.5) — arguments can contain data the user isn't
 * necessarily meant to see displayed raw. This maps known tool names to
 * fixed, human-safe display labels; anything unrecognized falls back to a
 * generic "Checking data…" rather than exposing the internal tool name.
 */
const TOOL_LABELS: Record<string, string> = {
  get_my_scope: "Checking your access",
  page_directory: "Looking up pages",
  resolve_entity: "Looking up record",
  pending_by_stage: "Checking pending items",
  stage_trace: "Tracing approval chain",
  pending_items: "Fetching pending list",
  build_deeplink: "Preparing link",
  inventory_stock: "Checking stock levels",
  payment_queue: "Checking payments",
  service_repair_queue: "Checking service/repair queue",
  count_where: "Counting records",
  sum_where: "Totaling values",
  top_n: "Ranking results",
  list_entities: "Fetching records",
  generate_report: "Building report",
};

function labelFor(name: string): string {
  return TOOL_LABELS[name] ?? "Checking data";
}

export function ToolTrace({ entries }: { entries: ToolTraceEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="tool-trace">
      {entries.map((entry, i) => (
        <span key={`${entry.name}-${i}`} className="tool-trace-chip" data-status={entry.status}>
          {entry.status === "running" ? <span className="tool-trace-spinner" /> : null}
          {labelFor(entry.name)}
          {entry.status === "done" && entry.rowCount != null ? ` · ${entry.rowCount} found` : ""}
        </span>
      ))}
    </div>
  );
}
