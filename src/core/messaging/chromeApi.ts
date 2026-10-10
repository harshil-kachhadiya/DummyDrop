import { browser } from 'wxt/browser';
import { PORT_NAME } from './protocol';
import type { FramePort, TabApi } from './tab';

/** TabApi backed by chrome.scripting / chrome.tabs (activeTab grants the access). */
export const chromeTabApi: TabApi = {
  async inject(tabId) {
    const results = await browser.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['/scanner.js'],
    });
    return results.map((r) => r.frameId).filter((id): id is number => typeof id === 'number');
  },
  connect(tabId, frameId) {
    return browser.tabs.connect(tabId, { name: PORT_NAME, frameId }) as unknown as FramePort;
  },
};
