import path from 'node:path';
import { expect, test } from './fixtures';

/** Looks at the Hindi screens: npx playwright test -c playwright.manual.config.ts hindi-shot */
test('capture Hindi screens', async ({ ext, open, popupFor }) => {
  await ext.worker.evaluate(() =>
    chrome.storage.local.set({ 'dd:settings': { onboarded: true, language: 'hi', lastSeenVersion: '1.5.0' } }),
  );
  const page = await open('/index.html');
  const popup = await popupFor(page);
  await popup.setViewportSize({ width: 400, height: 560 });
  await expect(popup.getByTestId('field-row').first()).toBeVisible();
  await popup.waitForTimeout(2500);
  await popup.screenshot({ path: path.resolve('video/out/hi-popup.png') });
  const opts = await ext.context.newPage();
  await opts.goto(`chrome-extension://${ext.id}/options.html`);
  await opts.setViewportSize({ width: 1100, height: 900 });
  await opts.waitForTimeout(800);
  await opts.screenshot({ path: path.resolve('video/out/hi-options.png') });
});
