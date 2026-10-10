import { browser } from 'wxt/browser';
import { chromeTabApi, type TabApi } from '../core/messaging';
import { chromeKV, SettingsStore, SitesStore } from '../core/storage';

export interface TabInfo {
  id: number;
  url?: string;
}

/** Everything the popup needs from the outside world, so tests can fake it. */
export interface PopupEnv {
  getActiveTab(): Promise<TabInfo | undefined>;
  tabApi: TabApi;
  settings: SettingsStore;
  sites: SitesStore;
  openOptions(): void;
  /** Per-site access to iframes from other origins (optional host permission, asked on click). */
  frameAccess: {
    has(origin: string): Promise<boolean>;
    /** Must be called straight from a click handler (browser requirement). */
    request(origins: string[]): Promise<boolean>;
  };
}

export function createChromeEnv(): PopupEnv {
  return {
    async getActiveTab() {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      return tab && typeof tab.id === 'number' ? { id: tab.id, ...(tab.url ? { url: tab.url } : {}) } : undefined;
    },
    tabApi: chromeTabApi,
    settings: new SettingsStore(chromeKV),
    sites: new SitesStore(chromeKV),
    openOptions: () => void browser.runtime.openOptionsPage(),
    frameAccess: {
      has: (origin) => browser.permissions.contains({ origins: [`${origin}/*`] }),
      request: (origins) => browser.permissions.request({ origins: origins.map((o) => `${o}/*`) }),
    },
  };
}
