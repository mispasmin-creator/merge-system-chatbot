/**
 * HTTP proxy to master-system-backend, used ONLY for derived/aggregate data
 * that cannot be correctly computed from a raw SQL query — currently just
 * inventory stock levels (see erpApi/inventory.ts and modelRegistry.ts's
 * comment on Inventory* models: "stock levels are DERIVED, not stored").
 *
 * Uses ERP_SERVICE_TOKEN, a long-lived credential for a dedicated service
 * `login` row — NEVER the calling user's own token. CLAUDE.md is explicit
 * about why: the backend enforces no server-side firm scoping, so forwarding
 * the user's token would let a malicious or buggy call ask the backend for
 * `firm=All` and get everything. This client is the one place in the service
 * allowed to call the backend directly, and every function in erpApi/*.ts
 * must pass exactly one resolved firm per call, never 'All'.
 */

export class ErpApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "ErpApiError";
  }
}

export interface ErpApiClientConfig {
  baseUrl: string;
  serviceToken?: string;
  timeoutMs?: number;
}

export async function erpApiGet<T>(
  config: ErpApiClientConfig,
  path: string,
  query: Record<string, string | number | undefined>
): Promise<T> {
  const url = new URL(path.replace(/^\/+/, ""), config.baseUrl.endsWith("/") ? config.baseUrl : `${config.baseUrl}/`);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }

  if (!config.serviceToken) {
    throw new ErpApiError("ERP_SERVICE_TOKEN is not configured, so live inventory data is unavailable.");
  }

  // Defense in depth: this client must never be the path by which `firm=All`
  // reaches the backend, even if a caller upstream made a mistake.
  if (url.searchParams.get("firm")?.toLowerCase() === "all") {
    throw new ErpApiError(`Refusing to call ${path} with firm=All — every erpApi call must resolve one concrete firm.`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs ?? 8_000);

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${config.serviceToken}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new ErpApiError(`${path} returned HTTP ${res.status}`, res.status);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}
