/**
 * DD-MM-YYYY, IST-pinned — matches the app's dominant date convention
 * (systems/store/lib/utils.ts's formatDate/formatDateTime). Report metadata
 * (generated-at) is always IST regardless of server timezone, since the
 * backend's own cron convention treats IST as canonical.
 */

export function formatDate(value: Date | string | null | undefined): string {
  if (value == null) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-");
}

export function formatDateTime(value: Date | string | null | undefined): string {
  if (value == null) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const datePart = formatDate(d);
  const timePart = d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
  return `${datePart} ${timePart}`;
}

export function nowIst(): Date {
  return new Date();
}
