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

export class MissingLetterheadLogoError extends Error {
  constructor() {
    super(`Letterhead logo missing at ${LOGO_PATH}. Run scripts/vendor-letterhead-logo.sh.`);
    this.name = "MissingLetterheadLogoError";
  }
}

function logoDataUri(): string {
  if (cachedLogoDataUri) return cachedLogoDataUri;
  if (!existsSync(LOGO_PATH)) throw new MissingLetterheadLogoError();
  const bytes = readFileSync(LOGO_PATH);
  cachedLogoDataUri = `data:image/jpeg;base64,${bytes.toString("base64")}`;
  return cachedLogoDataUri;
}

export interface LetterheadProps {
  firmScope: string; // "All Firms" or a specific canonical firm name
}

export function Letterhead({ firmScope }: LetterheadProps) {
  const identity = firmIdentityFor(firmScope === "All Firms" ? undefined : firmScope);
  return (
    <View style={styles.headerRow}>
      <View style={styles.logoContainer}>
        <Image style={styles.logo} src={logoDataUri()} />
      </View>
      <View style={styles.companyInfo}>
        <Text style={{ fontWeight: 700, fontSize: 10 }}>{identity.legalName ?? GROUP_LETTERHEAD.legalName}</Text>
        {identity.address ? <Text style={{ fontSize: 7 }}>{identity.address}</Text> : null}
        <Text style={{ fontSize: 7 }}>{identity.email ?? GROUP_LETTERHEAD.email}</Text>
      </View>
    </View>
  );
}
