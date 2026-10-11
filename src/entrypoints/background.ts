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

interface SidePanelApi {
  open(options: { windowId: number }): Promise<void>;
  setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
}
const sidePanelApi = (): SidePanelApi | undefined => (chrome as unknown as { sidePanel?: SidePanelApi }).sidePanel;

/**
 * What the toolbar icon (and Alt+Shift+F) does: open the popup, or - when the user chose "keep open" -
 * run `action.onClicked`, which opens the docked side panel.
 *
 * The browser's own "open the panel on icon click" setting is deliberately NOT used: in testing it opens the
 * panel without granting `activeTab` (the page stays unreadable) and a second click closes the panel.
 * `onClicked` grants `activeTab` and lets us reopen idempotently.
 */
async function applyActionMode(keepOpen: boolean): Promise<void> {
  try {
    await browser.action.setPopup({ popup: keepOpen ? '' : 'popup.html' });
    await sidePanelApi()?.setPanelBehavior({ openPanelOnActionClick: false });
  } catch {
    // An older browser without the side panel keeps the popup.
  }
}

async function syncActionMode(): Promise<void> {
  await applyActionMode((await new SettingsStore(chromeKV).load()).keepOpen);
}

export default defineBackground(() => {
  // Action popup/panel state is not persisted by the browser, so re-apply on every start.
  void syncActionMode();
  browser.runtime.onStartup.addListener(() => void syncActionMode());
  browser.runtime.onInstalled.addListener(() => void syncActionMode());
  new SettingsStore(chromeKV).subscribe((s) => void applyActionMode(s.keepOpen));

  // Icon click / Alt+Shift+F while "keep open" is on (there is no popup to open).
  browser.action.onClicked.addListener((tab) => {
    // Open straight away: the browser only allows it inside the click's user gesture.
    if (tab.windowId !== undefined)
      void sidePanelApi()
        ?.open({ windowId: tab.windowId })
        .catch(() => undefined);
    // Tell an already-open panel that this tab is now readable (the grant itself is silent).
    void browser.runtime.sendMessage({ t: 'granted', tabId: tab.id }).catch(() => undefined);
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command === FILL_COMMAND && tab) void fillAllWithActiveProfile(tab);
  });
});
