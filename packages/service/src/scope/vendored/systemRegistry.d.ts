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
}

export interface ParsedPermissions {
  isAdmin: boolean;
  isViewOnly: boolean;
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
