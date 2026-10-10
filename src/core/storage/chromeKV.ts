import { browser } from 'wxt/browser';
import type { KV } from './store';

/** KV backed by chrome.storage.local. Nothing is ever sent off-device. */
export const chromeKV: KV = {
  async get(key) {
    const out = await browser.storage.local.get(key);
    return out[key];
  },
  async set(key, value) {
    await browser.storage.local.set({ [key]: value });
  },
  async remove(key) {
    await browser.storage.local.remove(key);
  },
  subscribe(cb) {
    const listener = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
      if (area !== 'local') return;
      for (const [key, change] of Object.entries(changes)) cb(key, change.newValue);
    };
    browser.storage.onChanged.addListener(listener);
    return () => browser.storage.onChanged.removeListener(listener);
  },
};
