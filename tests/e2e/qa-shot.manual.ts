import path from 'node:path';
import { expect, test } from './fixtures';

/** Looks at the QA tools in a real browser: npx playwright test -c playwright.manual.config.ts qa-shot */
test('QA tools in the real popup', async ({ ext, open, popupFor }) => {
  await ext.worker.evaluate(() =>
    chrome.storage.local.set({ 'dd:settings': { onboarded: true, lastSeenVersion: '1.6.0' } }),
  );
  const page = await open('/index.html');
  const popup = await popupFor(page);
  await expect(popup.getByTestId('field-row').first()).toBeVisible();
  await popup.getByLabel('Data source for this fill').selectOption({ label: 'Invalid values' });
  await popup.getByRole('button', { name: 'Fill all' }).click();
  await expect(popup.getByTestId('toast')).toBeVisible();
  await popup.waitForTimeout(600);
  await popup.screenshot({ path: path.resolve('video/out/qa-popup.png') });
  await page.screenshot({ path: path.resolve('video/out/qa-page.png') });
  await popup.getByRole('button', { name: 'Required only' }).click();
  await popup.waitForTimeout(300);
  await popup.getByRole('button', { name: 'Clear ticked' }).click();
  await popup.waitForTimeout(600);
  await page.screenshot({ path: path.resolve('video/out/qa-page-cleared.png') });
});
