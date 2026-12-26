export interface NavItem {
  slug: string;
  label: string;
}
export interface SiteFacts {
  version: string;
  permissions: string[];
  optionalHosts: string[];
  shortcutOpen: string;
  shortcutFill: string;
  shortcutField: string;
  shortcutNext: string;
  types: { key: string; label: string }[];
  locales: string[];
  safeDomains: string[];
  commonDomains: string[];
  passwordLength: string;
  cards: { brand: string; number: string }[];
}
export const NAV: NavItem[];
export const EXTRA: NavItem[];
/** Every indexable page, in order. */
export const PAGES: string[];
export function readFacts(): SiteFacts;
/** Every file in the built site, keyed by relative path. */
export function buildSite(): Map<string, string | Buffer>;
/** Differences between a fresh build and what is on disk: [] when up to date. */
export function staleFiles(outDir?: string): string[];
