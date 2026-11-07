import { browser } from 'wxt/browser';
import {
  activeProfile,
  executeFill,
  fillAllKeys,
  isSiteAllowed,
  nextFieldKey,
  resolveChoices,
  withoutCardFields,
} from '../core/app';
import { chromeTabApi, classifyUrl, TabSession } from '../core/messaging';
import { isWhoAmI, type WhoAmIReply } from '../floating/messages';
import { chromeKV, normalizeHost, SettingsStore, SitesStore, type OpenStyle, type Settings } from '../core/storage';

const FILL_COMMAND = 'fill-all-active-profile';
const NEXT_COMMAND = 'fill-next-field';
const BADGE_CLEAR_MS = 3000;
const FIRST_FIELDS_TIMEOUT_MS = 2000;

async function flash(tabId: number, text: string, color: string): Promise<void> {
  await browser.action.setBadgeBackgroundColor({ tabId, color });
  await browser.action.setBadgeText({ tabId, text });
  setTimeout(() => void browser.action.setBadgeText({ tabId, text: '' }).catch(() => undefined), BADGE_CLEAR_MS);
}

/**
 * Shortcuts that act on the page without opening the popup. `all` fills every detected field with the active
 * profile; `next` fills just the next empty field, so a form can be walked through with the keyboard.
 * Card fields are left alone until the one-time card warning has been accepted in the popup.
 */
async function fillFromShortcut(tab: { id?: number; url?: string }, mode: 'all' | 'next'): Promise<void> {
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
  const remembered = sites[normalizeHost(host)];

  let gotFields!: () => void;
  const firstFields = new Promise<void>((resolve) => (gotFields = resolve));
  const session = new TabSession(chromeTabApi, tabId, {
    onFields: (fields) => fields.length > 0 && gotFields(),
    onHover: () => undefined,
  });
  try {
    await session.start();
    await Promise.race([firstFields, new Promise((r) => setTimeout(r, FIRST_FIELDS_TIMEOUT_MS))]);
    const choices = resolveChoices(session.fields, remembered, settings.customFields);
    const profile = activeProfile(settings);
    let keys: Set<string>;
    if (mode === 'next') {
      const next = nextFieldKey(session.fields, choices, settings.unknownFieldFill !== 'skip', profile?.recorded);
      keys = new Set(next ? [next] : []);
    } else {
      keys = fillAllKeys(session.fields, choices, settings.unknownFieldFill !== 'skip', profile?.recorded);
    }
    if (!settings.cardWarningAck) keys = withoutCardFields(session.fields, keys, choices);
    if (keys.size === 0) return void (await flash(tabId, mode === 'next' ? 'done' : '0', bad));
    const { summary } = await executeFill(session, {
      keys,
      explicit: false,
      settings,
      choices,
      useProfile: profile !== null,
    });
    if (summary.filled > 0) await settingsStore.update((s) => void (s.fillCount += 1));
    await flash(tabId, String(summary.filled), summary.filled > 0 ? '#12703d' : bad);
  } catch {
    await flash(tabId, '!', bad);
  } finally {
    session.stop();
  }
}

declare const __DD_E2E__: boolean;

interface SidePanelApi {
  open(options: { windowId: number }): Promise<void>;
  setOptions(options: { enabled: boolean }): Promise<void>;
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
async function applyActionMode(settings: Pick<Settings, 'keepOpen' | 'openStyle'>): Promise<void> {
  try {
    await browser.action.setPopup({ popup: settings.keepOpen ? '' : 'popup.html' });
    await sidePanelApi()?.setPanelBehavior({ openPanelOnActionClick: false });
    // The floating window replaces the docked panel, so switch the panel off. That is what lets a click open
    // the panel before the style is known (see handleActionClick) without it appearing for floating users.
    await sidePanelApi()?.setOptions({ enabled: !(settings.keepOpen && settings.openStyle === 'floating') });
  } catch {
    // An older browser without the side panel keeps the popup.
  }
}

/** Cached so a warm service worker knows the style without reading storage. */
let cachedStyle: OpenStyle | null = null;

function handleActionClick(tab: { id?: number; windowId?: number }): void {
  const tabId = tab.id;
  const windowId = tab.windowId;
  // `sidePanel.open` only works inside the click's user gesture, and awaiting storage (a cold service worker
  // has nothing cached) ends it - so it is called first, before the style is known. When the floating window
  // is the chosen style the panel is disabled (see applyActionMode), which makes this a no-op.
  const opening =
    windowId !== undefined && cachedStyle !== 'floating'
      ? sidePanelApi()
          ?.open({ windowId })
          .catch(() => undefined)
      : undefined;
  void (async () => {
    const style = cachedStyle ?? (await new SettingsStore(chromeKV).load()).openStyle;
    cachedStyle = style;
    if (style === 'floating' && tabId !== undefined) {
      // activeTab outlives the click, so this does not need the gesture.
      await browser.scripting
        .executeScript({ target: { tabId }, files: ['/floating-shell.js'] })
        .catch(() => undefined);
    }
    await opening;
    // Tell an already-open panel that this tab is now readable (the grant itself is silent).
    void browser.runtime.sendMessage({ t: 'granted', tabId }).catch(() => undefined);
  })();
}

async function syncActionMode(): Promise<void> {
  const settings = await new SettingsStore(chromeKV).load();
  cachedStyle = settings.openStyle;
  await applyActionMode(settings);
}

export default defineBackground(() => {
  // Action popup/panel state is not persisted by the browser, so re-apply on every start.
  void syncActionMode();
  browser.runtime.onStartup.addListener(() => void syncActionMode());
  browser.runtime.onInstalled.addListener(() => void syncActionMode());
  new SettingsStore(chromeKV).subscribe((s) => {
    cachedStyle = s.openStyle;
    void applyActionMode(s);
  });

  // Icon click / Alt+Shift+F while "keep open" is on (there is no popup to open).
  browser.action.onClicked.addListener((tab) => handleActionClick(tab));

  // The floating window's embedded UI asks which tab hosts it (extension frames have no `tabs.getCurrent`).
  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // Test build only: simulate a cold service worker (no cached open style) so the click path that
    // must read storage before opening the panel can be exercised with a real shortcut.
    if (__DD_E2E__ && (msg as { dd?: string } | null)?.dd === 'test-cold-cache') {
      cachedStyle = null;
      sendResponse(true);
      return undefined;
    }
    if (!isWhoAmI(msg)) return undefined;
    const reply: WhoAmIReply = {
      ...(typeof sender.tab?.id === 'number' ? { id: sender.tab.id } : {}),
      ...(typeof sender.tab?.windowId === 'number' ? { windowId: sender.tab.windowId } : {}),
      ...(sender.tab?.url ? { url: sender.tab.url } : {}),
    };
    sendResponse(reply);
    return undefined;
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command === FILL_COMMAND && tab) void fillFromShortcut(tab, 'all');
    if (command === NEXT_COMMAND && tab) void fillFromShortcut(tab, 'next');
  });
});
