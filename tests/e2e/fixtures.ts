import { chromium, test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServers, type TestServers } from './server';

const BUILD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.output-e2e/chrome-mv3');

export interface Extension {
  context: BrowserContext;
  worker: Worker;
  id: string;
}

interface WorkerFixtures {
  servers: TestServers;
  ext: Extension;
}

interface TestFixtures {
  /** Resets stored settings before every test (onboarding skipped). */
  clean: void;
  /** Open a page of the local test site. */
  open: (pagePath: string, opts?: { cross?: boolean }) => Promise<Page>;
  /** Open the popup for `page`, as if its toolbar icon had been clicked there. */
  popupFor: (page: Page, opts?: { onboarded?: boolean; url?: string }) => Promise<Page>;
  /** Open the side panel UI for `page` (as a tab, sized like a docked panel). `noGrant` hides the URL like an unclicked tab. */
  panelFor: (page: Page, opts?: { width?: number; height?: number; noGrant?: boolean }) => Promise<Page>;
  optionsPage: () => Promise<Page>;
}

/**
 * Launches real Chrome with the unpacked extension. The extension is loaded
 * over the DevTools protocol (branded Chrome ignores --load-extension) from a
 * copy in the temp dir, since a path containing spaces cannot be resolved.
 */
async function launchExtension(): Promise<Extension> {
  if (!fs.existsSync(path.join(BUILD_DIR, 'manifest.json'))) {
    throw new Error('Test build missing. Run `npm run build:e2e` first.');
  }
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-ext-'));
  fs.cpSync(BUILD_DIR, copy, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-profile-'));
  const channel = process.env.DD_BROWSER ?? 'chrome';
  // DD_DSF=2 renders at 2x, for crisp captures (the demo video).
  const scale = Number(process.env.DD_DSF ?? 1);
  const context = await chromium.launchPersistentContext(profile, {
    channel,
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--enable-unsafe-extension-debugging',
      // `deviceScaleFactor` does not reach the floating window's embedded frame, which would keep the display's own
      // scale (125% on many Windows laptops), so clicks inside it would miss.
      `--force-device-scale-factor=${scale}`,
      ...(process.env.DD_HEADLESS ? ['--headless=new'] : []),
    ],
    viewport: { width: 1100, height: 900 },
    deviceScaleFactor: scale,
  });
  const browser = context.browser();
  if (!browser) throw new Error('No browser handle for CDP');
  const cdp = await browser.newBrowserCDPSession();
  const { id } = (await cdp.send(
    'Extensions.loadUnpacked' as never,
    { path: copy.replace(/\\/g, '/') } as never,
  )) as unknown as {
    id: string;
  };
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15_000 }));
  return { context, worker, id };
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  servers: [
    async ({}, use) => {
      const s = await startServers();
      await use(s);
      await s.close();
    },
    { scope: 'worker' },
  ],
  ext: [
    async ({}, use) => {
      const ext = await launchExtension();
      await use(ext);
      await ext.context.close();
    },
    { scope: 'worker' },
  ],

  clean: [
    async ({ ext }, use) => {
      await ext.worker.evaluate(() => chrome.storage.local.clear());
      await use();
    },
    { auto: true },
  ],

  open: async ({ ext, servers }, use) => {
    const pages: Page[] = [];
    await use(async (pagePath, opts) => {
      const page = await ext.context.newPage();
      pages.push(page);
      await page.goto(`${opts?.cross ? servers.crossOrigin : servers.origin}${pagePath}`);
      return page;
    });
    await Promise.all(pages.map((p) => p.close().catch(() => undefined)));
  },

  popupFor: async ({ ext }, use) => {
    const popups: Page[] = [];
    await use(async (page, opts) => {
      await page.bringToFront();
      const tabId = await ext.worker.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return t?.id ?? -1;
      });
      if (opts?.onboarded !== false) {
        await ext.worker.evaluate(async () => {
          const cur = ((await chrome.storage.local.get('dd:settings'))['dd:settings'] ?? {}) as Record<string, unknown>;
          await chrome.storage.local.set({ 'dd:settings': { ...cur, onboarded: true } });
        });
      }
      const popup = await ext.context.newPage();
      popups.push(popup);
      // The popup normally asks for the *active* tab; as a regular tab that would be itself.
      await popup.addInitScript(
        ([id, url]) => {
          chrome.tabs.query = (() => Promise.resolve([{ id, url }])) as unknown as typeof chrome.tabs.query;
        },
        [tabId, opts?.url ?? page.url()] as const,
      );
      await popup.setViewportSize({ width: 400, height: 560 });
      await popup.goto(`chrome-extension://${ext.id}/popup.html`);
      return popup;
    });
    await Promise.all(popups.map((p) => p.close().catch(() => undefined)));
  },

  panelFor: async ({ ext }, use) => {
    const panels: Page[] = [];
    await use(async (page, opts) => {
      await page.bringToFront();
      const tabId = await ext.worker.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return t?.id ?? -1;
      });
      await ext.worker.evaluate(async () => {
        const cur = ((await chrome.storage.local.get('dd:settings'))['dd:settings'] ?? {}) as Record<string, unknown>;
        await chrome.storage.local.set({ 'dd:settings': { ...cur, onboarded: true } });
      });
      const panel = await ext.context.newPage();
      panels.push(panel);
      await panel.addInitScript(
        ([id, url]) => {
          chrome.tabs.query = (() =>
            Promise.resolve([url ? { id, url } : { id }])) as unknown as typeof chrome.tabs.query;
        },
        [tabId, opts?.noGrant ? '' : page.url()] as const,
      );
      await panel.setViewportSize({ width: opts?.width ?? 360, height: opts?.height ?? 700 });
      await panel.goto(`chrome-extension://${ext.id}/sidepanel.html`);
      return panel;
    });
    await Promise.all(panels.map((p) => p.close().catch(() => undefined)));
  },

  optionsPage: async ({ ext }, use) => {
    const pages: Page[] = [];
    await use(async () => {
      await ext.worker.evaluate(async () => {
        const cur = ((await chrome.storage.local.get('dd:settings'))['dd:settings'] ?? {}) as Record<string, unknown>;
        await chrome.storage.local.set({ 'dd:settings': { ...cur, onboarded: true } });
      });
      const page = await ext.context.newPage();
      pages.push(page);
      await page.goto(`chrome-extension://${ext.id}/options.html`);
      return page;
    });
    await Promise.all(pages.map((p) => p.close().catch(() => undefined)));
  },
});

export { expect } from '@playwright/test';

/** Rows of the popup's field list, keyed by label. */
export async function rowLabels(popup: Page): Promise<string[]> {
  await popup.getByTestId('field-row').first().waitFor();
  return popup.locator('[data-testid=field-row] label span:first-child').allTextContents();
}

export function row(popup: Page, label: string) {
  return popup.locator('[data-testid=field-row]', {
    has: popup.locator('label span:first-child', {
      hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    }),
  });
}
