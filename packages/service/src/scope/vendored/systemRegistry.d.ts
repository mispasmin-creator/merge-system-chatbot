// Type declarations for the vendored, plain-JS systemRegistry.js.
// Kept separate from the .js file itself so `vendor-system-registry.sh` can
// overwrite the .js file byte-for-byte without touching hand-written types.

export const ALL_FIRMS: string[];

export interface PageEntry {
  key: string;
  label: string;
  path: string;
  hidden?: boolean;
}

export interface SystemEntry {
  label: string;
  basePath: string;
  pages: PageEntry[];
}

export const SYSTEM_REGISTRY: Record<string, SystemEntry>;

export interface PageFirmsEntry {
  firms: string[];
  readOnly: boolean;
  read?: boolean;
  write?: boolean;
}

/** New namespaced page key -> the older key(s) that still open it. */
export const NEW_TO_LEGACY_KEY_MAP: Record<string, string[]>;

export interface ParsedPermissions {
  isAdmin: boolean;
  /**
   * New 3-tier axis (added alongside the frontend's native super_admin
   * support): true only for the Super Admin tier. isAdmin is true for BOTH
   * admin and super_admin (unchanged meaning: "sees every page/firm") — this
   * is the separate "may edit/revert an already-submitted record" axis. This
   * service is read-only regardless, so it grants nothing extra here, but is
   * captured for completeness/future use and to keep this .d.ts honest about
   * what the real function returns.
   */
  isSuperAdmin: boolean;
  canEditRevert: boolean;
  isViewOnly: boolean;
  /** true when page_access lists specific pages (rather than "all"/"viewonly"/empty). */
  hasGranularPages: boolean;
  allowedPages: string[];
  pageFirmsMap: Record<string, PageFirmsEntry>;
  hasPageAccess: (pageKeyOrLabel: string, firmName?: string) => boolean;
  isPageReadOnly: (pageKeyOrLabel: string) => boolean;
}

export function parseUserPermissions(
  rawAccess: string | Record<string, unknown> | unknown[] | null | undefined,
  userRole?: string | null
): ParsedPermissions;

export function getPageKeys(systemKey: string): string[];
export function getVisiblePages(systemKey: string): PageEntry[];
export function getSystemByPath(basePath: string): SystemEntry | undefined;

export function buildAllSystemPermissions(isReadOnly?: boolean): {
  generatedPageFirms: Record<string, PageFirmsEntry>;
  generatedPermissions: string[];
};
