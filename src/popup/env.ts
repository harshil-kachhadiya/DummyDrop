import { browser } from 'wxt/browser';
import { chromeTabApi, hasFileAccess, type TabApi } from '../core/messaging';
import type { FloatingCommandName, WhoAmIReply } from '../floating/messages';
import { STORE_REVIEWS_URL } from '../core/app';
import { chromeKV, LearnedStore, SettingsStore, SitesStore } from '../core/storage';

export interface TabInfo {
  id: number;
  windowId?: number;
  /** Hidden by the browser until the user has clicked the extension on this tab (activeTab). */
  url?: string;
  /** Local files may be read ("Allow access to file URLs" is on). */
  fileAccess?: boolean;
}

/**
 * `popup`: the toolbar popup (closes when you click away). `panel`: the docked side panel (stays open).
 * `floating`: embedded in a draggable window on the page (stays open, movable, can fade).
 */
export type Variant = 'popup' | 'panel' | 'floating';

export interface TabEvent {
  tabId: number;
  /**
   * `activated`: the user switched tabs. `navigating`: the tab started loading a new page.
   * `loaded`: the page finished loading (its final address is now known).
   * `granted`: the user clicked the toolbar icon on this tab, so it is now readable.
   */
  kind: 'activated' | 'navigating' | 'loaded' | 'granted';
}

/** Everything the popup/panel needs from the outside world, so tests can fake it. */
export interface PopupEnv {
  getActiveTab(): Promise<TabInfo | undefined>;
  tabApi: TabApi;
  settings: SettingsStore;
  sites: SitesStore;
  /** Field wording learned from choices made on other sites. */
  learned: LearnedStore;
  /** The installed extension version, to tell when "what's new" is due. */
  version: string;
  /** The store's review page; empty until the listing exists. */
  reviewUrl: string;
  /** Open a web page in a new tab. */
  openUrl(url: string): void;
  /** Open settings, optionally at a section (for example `access`). */
  openOptions(section?: string): void;
  /** Per-site access to iframes from other origins (optional host permission, asked on click). */
  frameAccess: {
    has(origin: string): Promise<boolean>;
    /** Must be called straight from a click handler (browser requirement). */
    request(origins: string[]): Promise<boolean>;
  };
  /**
   * "Keep active on this site": optional host access, granted per host. `request` must be called
   * straight from a click handler (browser requirement).
   */
  siteAccess: {
    has(pattern: string): Promise<boolean>;
    request(patterns: string[]): Promise<boolean>;
    remove(patterns: string[]): Promise<boolean>;
  };
  /** Fires when site access is granted or revoked anywhere (settings, another popup, the browser). */
  onSiteAccessChange?(cb: () => void): () => void;
  /** The docked side panel. `open` must be called straight from a click handler. */
  panel: {
    supported: boolean;
    open(): Promise<void>;
    /** Close the panel if the browser supports it; resolves false when it can't. */
    close(): Promise<boolean>;
  };
  /** The floating window on the page. */
  floating: {
    supported: boolean;
    /** Show the draggable icon and window on the active tab. Needs a click or an always-on site. */
    open(): Promise<void>;
    /** Tell the window shell on this tab what to do (from the embedded UI). */
    command(cmd: FloatingCommandName, on?: boolean): void;
  };
  /** Side panel only: fires when the active tab changes or starts navigating. */
  onTabChange?(cb: (e: TabEvent) => void): () => void;
  /** Close this popup window (no-op in the side panel). */
  closeSelf(): void;
}

export function createChromeEnv(variant: Variant = 'popup'): PopupEnv {
  // Remembered so `panel.open()` can run synchronously inside the click that asked for it.
  let windowId: number | undefined;
  let hostTabId: number | undefined;
  let activeTabId: number | undefined;
  const sidePanel = (chrome as unknown as { sidePanel?: SidePanelApi }).sidePanel;

  return {
    async getActiveTab() {
      if (variant === 'floating') {
        // Embedded in one page: this is that page's tab, whichever tab happens to be active.
        const me = (await browser.runtime.sendMessage({ dd: 'whoami' }).catch(() => undefined)) as
          WhoAmIReply | undefined;
        if (!me || typeof me.id !== 'number') return undefined;
        hostTabId = me.id;
        windowId = me.windowId;
        return {
          id: me.id,
          ...(typeof me.windowId === 'number' ? { windowId: me.windowId } : {}),
          ...(me.url ? { url: me.url } : {}),
          ...(me.url?.startsWith('file:') ? { fileAccess: await hasFileAccess() } : {}),
        };
      }
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab || typeof tab.id !== 'number') return undefined;
      windowId = tab.windowId;
      activeTabId = tab.id;
      return {
        id: tab.id,
        ...(typeof tab.windowId === 'number' ? { windowId: tab.windowId } : {}),
        ...(tab.url ? { url: tab.url } : {}),
        ...(tab.url?.startsWith('file:') ? { fileAccess: await hasFileAccess() } : {}),
      };
    },
    tabApi: chromeTabApi,
    settings: new SettingsStore(chromeKV),
    sites: new SitesStore(chromeKV),
    learned: new LearnedStore(chromeKV),
    version: browser.runtime.getManifest().version,
    reviewUrl: STORE_REVIEWS_URL,
    openUrl: (url) => void browser.tabs.create({ url }),
    openOptions: (section) => {
      if (section) void browser.tabs.create({ url: chrome.runtime.getURL(`/options.html#${section}`) });
      else void browser.runtime.openOptionsPage();
    },
    siteAccess: {
      has: (pattern) => browser.permissions.contains({ origins: [pattern] }),
      request: (patterns) => browser.permissions.request({ origins: patterns }),
      remove: (patterns) => browser.permissions.remove({ origins: patterns }),
    },
    onSiteAccessChange(cb) {
      browser.permissions.onAdded.addListener(cb);
      browser.permissions.onRemoved.addListener(cb);
      return () => {
        browser.permissions.onAdded.removeListener(cb);
        browser.permissions.onRemoved.removeListener(cb);
      };
    },
    frameAccess: {
      has: (origin) => browser.permissions.contains({ origins: [`${origin}/*`] }),
      request: (origins) => browser.permissions.request({ origins: origins.map((o) => `${o}/*`) }),
    },
    floating: {
      supported: typeof chrome.scripting?.executeScript === 'function',
      async open() {
        if (activeTabId === undefined) throw new Error('No tab to open the floating window on');
        await browser.scripting.executeScript({ target: { tabId: activeTabId }, files: ['/floating-shell.js'] });
      },
      command(cmd, on) {
        const tabId = variant === 'floating' ? hostTabId : activeTabId;
        if (tabId === undefined) return;
        void browser.tabs
          .sendMessage(tabId, { dd: 'floating', cmd, ...(on === undefined ? {} : { on }) })
          .catch(() => undefined);
      },
    },
    panel: {
      supported: typeof sidePanel?.open === 'function',
      async open() {
        if (!sidePanel || windowId === undefined) throw new Error('The side panel is not available');
        await sidePanel.open({ windowId });
      },
      async close() {
        if (!sidePanel?.close || windowId === undefined) return false;
        await sidePanel.close({ windowId });
        return true;
      },
    },
    ...(variant === 'panel'
      ? {
          onTabChange(cb: (e: TabEvent) => void) {
            const activated = (info: { tabId: number }): void => cb({ tabId: info.tabId, kind: 'activated' });
            const updated = (tabId: number, change: { status?: string }): void => {
              if (change.status === 'loading') cb({ tabId, kind: 'navigating' });
              else if (change.status === 'complete') cb({ tabId, kind: 'loaded' });
            };
            const message = (msg: unknown): void => {
              const m = msg as { t?: string; tabId?: number } | null;
              if (m?.t === 'granted' && typeof m.tabId === 'number') cb({ tabId: m.tabId, kind: 'granted' });
            };
            browser.tabs.onActivated.addListener(activated);
            browser.tabs.onUpdated.addListener(updated);
            browser.runtime.onMessage.addListener(message);
            return () => {
              browser.tabs.onActivated.removeListener(activated);
              browser.tabs.onUpdated.removeListener(updated);
              browser.runtime.onMessage.removeListener(message);
            };
          },
        }
      : {}),
    closeSelf: () => {
      if (variant === 'popup') window.close();
    },
  };
}

interface SidePanelApi {
  open(options: { windowId: number }): Promise<void>;
  close?(options: { windowId: number }): Promise<void>;
}
