/**
 * The renderer OWNS these formats — the model only picks the enum (see
 * spec/schema.ts's ColumnFormat), never invents `$1,234.00` or a custom
 * decimal count. Matches the app's own conventions (CLAUDE.md's "Units,
 * currency, number formatting" section): en-IN, ₹, DD-MM-YYYY.
 */

export function inr0(value: number | null | undefined): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

export function inr2(value: number | null | undefined): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    value
  );
}

/**
 * Compact Indian notation — Cr/L/K, matching the two identical
 * implementations already in the app (systems/store/components/views/
 * Dashboard.tsx:28-33, systems/freight-payment/components/
 * OperationsDashboard.tsx:123-129).
 */
export function inrCompact(value: number | null | undefined): string {
  if (value == null) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_00_00_000) return `${sign}₹${(abs / 1_00_00_000).toFixed(1)}Cr`;
  if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(1)}L`;
  if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)}K`;
  return `${sign}₹${abs.toFixed(0)}`;
}

export function intFmt(value: number | null | undefined): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-IN").format(Math.round(value));
}

export function qty(value: number | null | undefined, unit?: string | null): string {
  if (value == null) return "—";
  const formatted = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function pct(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function days(value: number | null | undefined): string {
  if (value == null) return "—";
  const rounded = Math.round(value);
  return `${rounded} day${rounded === 1 ? "" : "s"}`;
}

export function boolFmt(value: boolean | null | undefined): string {
  if (value == null) return "—";
  return value ? "Yes" : "No";
}
