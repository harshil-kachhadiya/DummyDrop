import { browser } from 'wxt/browser';
import { activeProfile, executeFill, fillAllKeys, isSiteAllowed } from '../core/app';
import { chromeTabApi, classifyUrl, TabSession } from '../core/messaging';
import { chromeKV, normalizeHost, SettingsStore, SitesStore } from '../core/storage';

const FILL_COMMAND = 'fill-all-active-profile';
const BADGE_CLEAR_MS = 3000;
const FIRST_FIELDS_TIMEOUT_MS = 2000;

async function flash(tabId: number, text: string, color: string): Promise<void> {
  await browser.action.setBadgeBackgroundColor({ tabId, color });
  await browser.action.setBadgeText({ tabId, text });
  setTimeout(() => void browser.action.setBadgeText({ tabId, text: '' }).catch(() => undefined), BADGE_CLEAR_MS);
}

/** Shortcut: fill every detected field using the active profile, without opening the popup. */
async function fillAllWithActiveProfile(tab: { id?: number; url?: string }): Promise<void> {
  const tabId = tab.id;
  if (tabId === undefined) return;
  const bad = '#b42318';
  const page = classifyUrl(tab.url);
  if (!page.ok) return void (await flash(tabId, '!', bad));

  const settingsStore = new SettingsStore(chromeKV);
  const settings = await settingsStore.load();
  const host = new URL(tab.url as string).hostname;
  if (!isSiteAllowed(settings.siteRules, host)) return void (await flash(tabId, 'off', bad));

  const sites = await new SitesStore(chromeKV).load();
  const choices = sites[normalizeHost(host)];

  let gotFields!: () => void;
  const firstFields = new Promise<void>((resolve) => (gotFields = resolve));
  const session = new TabSession(chromeTabApi, tabId, {
    onFields: (fields) => fields.length > 0 && gotFields(),
    onHover: () => undefined,
  });
  try {
    await session.start();
    await Promise.race([firstFields, new Promise((r) => setTimeout(r, FIRST_FIELDS_TIMEOUT_MS))]);
    const keys = fillAllKeys(session.fields, choices);
    if (keys.size === 0) return void (await flash(tabId, '0', bad));
    const { summary } = await executeFill(session, {
      keys,
      explicit: false,
      settings,
      choices,
      useProfile: activeProfile(settings) !== null,
    });
    await flash(tabId, String(summary.filled), summary.filled > 0 ? '#12703d' : bad);
  } catch {
    await flash(tabId, '!', bad);
  } finally {
    session.stop();
  }
}

export default defineBackground(() => {
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === FILL_COMMAND && tab) void fillAllWithActiveProfile(tab);
  });
});
