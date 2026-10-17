import type { Settings } from '../storage/schema';

/** The website. Keep in step with `siteUrl` in site-src/config.json (a test checks). */
export const SITE_URL = 'https://dummydrop.extention.in/';
export const WHATS_NEW_URL = `${SITE_URL}whats-new.html`;

/**
 * The store's review page. Empty until the listing is live: while it is empty the review prompt never appears.
 * Set it to the listing's reviews address (https://chromewebstore.google.com/detail/<id>/reviews) after approval.
 */
export const STORE_REVIEWS_URL = '';

/** Successful fills before the one-time, gentle review prompt. */
export const REVIEW_AFTER_FILLS = 10;

export type Notice = 'whatsNew' | 'review';

/** The one notice to show now, if any: what changed since the last version seen, else the review prompt. */
export function pendingNotice(settings: Settings, version: string, reviewUrl: string): Notice | null {
  if (!settings.onboarded) return null;
  if (settings.lastSeenVersion !== version) return 'whatsNew';
  if (reviewUrl !== '' && settings.reviewState === 'idle' && settings.fillCount >= REVIEW_AFTER_FILLS) return 'review';
  return null;
}
