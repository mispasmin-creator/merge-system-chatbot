import { describe, test, expect } from "bun:test";
import { createStore, applySseEvent } from "../src/state/store.js";
import { resolveArtifactUrl } from "../src/api/client.js";
import type { ReportArtifactMeta } from "../src/api/types.js";

const SAMPLE_PDF: ReportArtifactMeta = {
  artifactId: "rep_12345678",
  title: "Top Purchases — November 2026",
  filename: "top-purchases-november-2026.pdf",
  format: "pdf",
  mimeType: "application/pdf",
  downloadUrl: "/v1/reports/rep_12345678/pdf",
  rowCount: 12,
  sizeBytes: 18432,
  expiresAt: "2026-12-14T12:00:00.000Z",
};

const SAMPLE_XLSX: ReportArtifactMeta = {
  artifactId: "rep_87654321",
  title: "Top Purchases — November 2026",
  filename: "top-purchases-november-2026.xlsx",
  format: "xlsx",
  mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  downloadUrl: "/v1/reports/rep_87654321/excel",
  rowCount: 12,
  sizeBytes: 9420,
  expiresAt: "2026-12-14T12:00:00.000Z",
};

describe("widget report artifact store & URL resolution", () => {
  test("applySseEvent attaches PDF and Excel artifacts to the active assistant message and deduplicates", () => {
    const store = createStore();
    const msgId = store.startAssistantMessage();

    applySseEvent(store, msgId, true, { event: "artifact", data: SAMPLE_PDF });
    applySseEvent(store, msgId, true, { event: "artifact", data: SAMPLE_XLSX });
    applySseEvent(store, msgId, true, { event: "artifact", data: SAMPLE_PDF }); // duplicate ignored

    const msg = store.getState().messages.find((m) => m.id === msgId)!;
    expect(msg.artifacts).toHaveLength(2);
    expect(msg.artifacts.map((a) => a.format)).toEqual(["pdf", "xlsx"]);
  });

  test("resolveArtifactUrl resolves /v1/reports/... cleanly against apiBase ending in /v1", () => {
    expect(resolveArtifactUrl("https://chat.example.com/v1", "/v1/reports/rep_12345678/pdf")).toBe(
      "https://chat.example.com/v1/reports/rep_12345678/pdf"
    );
    expect(resolveArtifactUrl("http://localhost:5100/v1/", "/v1/reports/rep_87654321/excel")).toBe(
      "http://localhost:5100/v1/reports/rep_87654321/excel"
    );
  });
});
