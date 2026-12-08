import { useState } from "react";
import type { ReportArtifactMeta } from "../api/types.js";
import { ArrowUpRightIcon, DownloadIcon, FileTextIcon } from "./icons.js";

export interface ReportCardProps {
  artifact: ReportArtifactMeta;
  onDownload: (artifact: ReportArtifactMeta, save?: boolean) => Promise<void>;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function ReportCard({ artifact, onDownload }: ReportCardProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPdf = artifact.format === "pdf";
  const formatLabel = isPdf ? "PDF" : "XLSX";
  const actionLabel = busy ? (isPdf ? "Opening..." : "Downloading...") : isPdf ? "Open PDF" : "Download Excel";

  const handleClick = async (save = false) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDownload(artifact, save);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="report-card" data-format={artifact.format}>
      <div className="report-card-main">
        <div className="report-card-icon" aria-hidden>
          <FileTextIcon />
        </div>
        <div className="report-card-info">
          <div className="report-card-title-row">
            <strong className="report-card-title">{artifact.title}</strong>
            <span className="report-card-badge">{formatLabel}</span>
          </div>
          <div className="report-card-meta">
            <span>{artifact.filename}</span>
            <span>•</span>
            <span>{artifact.rowCount} rows</span>
            <span>•</span>
            <span>{formatSize(artifact.sizeBytes)}</span>
          </div>
        </div>
      </div>
      <div className="report-card-actions" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" className="report-card-btn" onClick={() => handleClick(false)} disabled={busy}>
          {isPdf ? <ArrowUpRightIcon /> : <DownloadIcon />}
          <span>{actionLabel}</span>
        </button>
        {isPdf ? (
          <button type="button" className="report-card-btn" onClick={() => handleClick(true)} disabled={busy}>
            <DownloadIcon />
            <span>Download PDF</span>
          </button>
        ) : null}
      </div>
      {error ? <div className="report-card-error">{error}</div> : null}
    </div>
  );
}
