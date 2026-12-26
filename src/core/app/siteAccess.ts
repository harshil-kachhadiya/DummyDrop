import { isValidHost } from '../storage/importExport';
import { normalizeHost } from '../storage/schema';

/**
 * "Keep active on this site": optional host access, granted per host by the user. Both http and
 * https are covered so a redirect between them doesn't drop access.
 */
export const sitePattern = (host: string): string => `*://${host.trim().toLowerCase()}/*`;

/**
 * The patterns for a site typed into settings. "example.com" and "www.example.com" are the same site to the person
 * typing it, but two hosts to the browser.
 */
export function sitePatterns(host: string): string[] {
  const base = host
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
  const named = base.includes('.') && !/^[\d.]+$/.test(base);
  return named ? [sitePattern(base), sitePattern(`www.${base}`)] : [sitePattern(base)];
}

/** http(s) pages are the only ones an extension can ever work on. */
export function isScannableUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function hostnameOf(url: string | undefined): string | null {
  try {
    return url ? new URL(url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

export interface GrantedSite {
  /** The exact pattern the browser holds (what `permissions.remove` needs). */
  pattern: string;
  /** Human-readable: `example.com`, or `https://pay.example.net` for a single-scheme grant. */
  label: string;
  /** `site`: kept active by the user. `frame`: allowed for an embedded iframe. */
  kind: 'site' | 'frame';
}

/**
 * Turn the browser's list of granted host patterns into rows for settings. Broad patterns
 * (all sites, or whole schemes) are not something the user granted per site, so they are skipped.
 */
export function describeGrants(patterns: readonly string[]): GrantedSite[] {
  const out: GrantedSite[] = [];
  for (const pattern of patterns) {
    const m = /^(\*|https?):\/\/([^/*]+)\/\*$/.exec(pattern);
    if (!m) continue;
    const [, scheme, host] = m as unknown as [string, string, string];
    if (!isValidHost(host.replace(/:\d{1,5}$/, ''))) continue;
    out.push(
      scheme === '*'
        ? { pattern, label: host, kind: 'site' }
        : { pattern, label: `${scheme}://${host}`, kind: 'frame' },
    );
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Validate what the user typed into "add a site"; returns the host or an error message. */
export function parseSiteInput(input: string): { ok: true; host: string } | { ok: false; message: string } {
  const host = normalizeHost(input);
  if (!host) return { ok: false, message: 'Enter a site like example.com.' };
  if (!isValidHost(host) || (!host.includes('.') && host !== 'localhost')) {
    return { ok: false, message: 'Enter a site like example.com (no spaces, paths or wildcards).' };
  }
  return { ok: true, host };
}
