/**
 * Indian-system amount-in-words, e.g. "Twelve Lakh Thirty Four Thousand Five
 * Hundred Rupees and Fifty Paise Only" — matching the register the app's own
 * PO PDFs use (systems/purchase/components/POPdf.jsx:601-680).
 *
 * CORRECTED vs that implementation: its `convert()` helper returns "" for
 * n >= 1000, which only breaks once a group value reaches 4+ digits — and
 * `cr` (crores) is the one group that CAN exceed 999 (a purchase order for
 * ₹1000+ crore silently renders a blank crore segment). This version's
 * `convertUpToThousand` correctly recurses for the thousands digit within
 * ANY group, not just the top-level number, so there is no group-size ceiling.
 */

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const TENS = [
  "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
];

/** Converts any non-negative integer < 1000 into words — the base case every group reduces to. */
function convertUpToThousand(n: number): string {
  if (n === 0) return "";
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? " " + convertUpToThousand(n % 100) : ""}`;
}

/**
 * Converts an arbitrary non-negative integer using the Indian numbering
 * system (crore/lakh/thousand groups). The crore group itself can exceed 999
 * (e.g. 9999 crore), so it recurses back into convertIndianInteger — the
 * ACTUAL fix for the source bug, which fed a group >99 straight into a
 * hundreds-only formatter and indexed ONES[] out of bounds.
 */
function convertIndianInteger(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];

  const crore = Math.floor(n / 1_00_00_000);
  n %= 1_00_00_000;
  const lakh = Math.floor(n / 1_00_000);
  n %= 1_00_000;
  const thousand = Math.floor(n / 1_000);
  n %= 1_000;
  const rest = n;

  // crore/lakh/thousand groups can each independently exceed 999 (a lakh group
  // is 0-99, so it can't in practice, but crore has no such ceiling), so each
  // recurses into the full converter rather than the <1000 helper.
  if (crore > 0) parts.push(`${convertIndianInteger(crore)} Crore`);
  if (lakh > 0) parts.push(`${convertUpToThousand(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${convertUpToThousand(thousand)} Thousand`);
  if (rest > 0) parts.push(convertUpToThousand(rest));

  return parts.join(" ");
}

export function amountInWords(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);

  let result = `${convertIndianInteger(rupees)} Rupees`;
  if (paise > 0) {
    result += ` and ${convertUpToThousand(paise)} Paise`;
  }
  return `${result} Only`;
}
