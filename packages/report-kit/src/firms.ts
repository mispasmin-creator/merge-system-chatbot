/**
 * Per-firm letterhead identity. OPEN QUESTION FOR THE BUSINESS (CLAUDE.md's
 * report design spec): do the nine firms have distinct legal names /
 * addresses / GSTINs that must appear on reports? Shipped with only
 * `displayName` populated — every firm falls back to the group letterhead
 * (chrome/Letterhead.tsx) plus a "Firm scope: X" line in the metadata block.
 * DO NOT invent a GSTIN or address here — a wrong one on a document someone
 * forwards to a vendor is a real liability, not a cosmetic detail.
 */

export interface FirmIdentity {
  displayName: string;
  legalName?: string;
  address?: string;
  gstin?: string;
  email?: string;
}

// Keyed by the canonical firm names from systems/core/config/systemRegistry.js:36-46.
export const FIRM_IDENTITY: Record<string, FirmIdentity> = {
  Pmmpl: { displayName: "Pmmpl" },
  Purab: { displayName: "Purab" },
  Rkl: { displayName: "Rkl" },
  Refrasynth: {
    displayName: "Refrasynth",
    // The one firm with a confirmed legal identity, sourced from the app's own
    // PO PDF (systems/store/components/views/CreatePO.tsx:183-184) — reused
    // here, not invented.
    legalName: "REFRASYNTH MINERALS INDIA PRIVATE LIMITED",
    address: "Near Tarpongi TollPlaza, PO Devri, Akoli, Raipur, Chhattisgarh, 493221",
  },
  Refratech: { displayName: "Refratech" },
  "PMM Logisol": { displayName: "PMM Logisol" },
  "PMM Retail": { displayName: "PMM Retail" },
  "PMM Infra": { displayName: "PMM Infra" },
  "PMM Ventures": { displayName: "PMM Ventures" },
};

export const GROUP_LETTERHEAD = {
  legalName: "Pasmin Group",
  email: "pmmpl@pasmin.com",
};

export function firmIdentityFor(firmName: string | undefined): FirmIdentity {
  if (!firmName) return { displayName: "All Firms" };
  return FIRM_IDENTITY[firmName] ?? { displayName: firmName };
}
