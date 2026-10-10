import { browser } from 'wxt/browser';
import { chromeKV, SettingsStore, SitesStore } from '../core/storage';

export interface ShortcutInfo {
  name: string;
  description: string;
  /** Empty when the user hasn't assigned one. */
  shortcut: string;
}

/** Everything the options page needs from the outside world (faked in tests). */
export interface OptionsEnv {
  settings: SettingsStore;
  sites: SitesStore;
  getShortcuts(): Promise<ShortcutInfo[]>;
  openShortcutsPage(): void;
  /** Save text as a file in the user's downloads (no extra permission: a local blob link). */
  download(filename: string, text: string): void;
  now(): number;
}

export function createChromeOptionsEnv(): OptionsEnv {
  return {
    settings: new SettingsStore(chromeKV),
    sites: new SitesStore(chromeKV),
    async getShortcuts() {
      const all = await browser.commands.getAll();
      return all.map((c) => ({
        name: c.name ?? '',
        description: c.description ?? '',
        shortcut: c.shortcut ?? '',
      }));
    },
    openShortcutsPage: () => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' }),
    download(filename, text) {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    now: () => Date.now(),
  };
}
