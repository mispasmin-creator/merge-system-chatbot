/**
 * Reuses Passary.jpeg — the only asset the app currently embeds in a
 * generated PDF (systems/store/components/views/CreatePO.tsx's
 * getLogoBase64 + POPdf.tsx's layout) — base64'd ONCE at module load rather
 * than fetched per report.
 */
import { View, Image, Text } from "@react-pdf/renderer";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { styles } from "./theme.js";
import { GROUP_LETTERHEAD, firmIdentityFor } from "../firms.js";

const LOGO_PATH = fileURLToPath(new URL("../assets/Passary.jpeg", import.meta.url));

let cachedLogoDataUri: string | null = null;

let warnedMissingLogo = false;

/**
 * The logo is optional: a missing file must not stop a report from being produced.
 * The letterhead then shows the company name/address text only, and a single
 * warning is logged so the gap is visible. Run scripts/vendor-letterhead-logo.sh
 * (or set LOGO_SRC) to add the logo.
 */
function logoDataUri(): string | null {
  if (cachedLogoDataUri) return cachedLogoDataUri;
  if (!existsSync(LOGO_PATH)) {
    if (!warnedMissingLogo) {
      warnedMissingLogo = true;
      console.warn(`[report-kit] Letterhead logo not found at ${LOGO_PATH}; reports will use a text-only letterhead.`);
    }
    return null;
  }
  const bytes = readFileSync(LOGO_PATH);
  cachedLogoDataUri = `data:image/jpeg;base64,${bytes.toString("base64")}`;
  return cachedLogoDataUri;
}

export interface LetterheadProps {
  firmScope: string; // "All Firms" or a specific canonical firm name
}

export function Letterhead({ firmScope }: LetterheadProps) {
  const identity = firmIdentityFor(firmScope === "All Firms" ? undefined : firmScope);
  const logo = logoDataUri();
  return (
    <View style={styles.headerRow}>
      <View style={styles.logoContainer}>{logo ? <Image style={styles.logo} src={logo} /> : null}</View>
      <View style={styles.companyInfo}>
        <Text style={{ fontWeight: 700, fontSize: 10 }}>{identity.legalName ?? GROUP_LETTERHEAD.legalName}</Text>
        {identity.address ? <Text style={{ fontSize: 7 }}>{identity.address}</Text> : null}
        <Text style={{ fontSize: 7 }}>{identity.email ?? GROUP_LETTERHEAD.email}</Text>
      </View>
    </View>
  );
}
