import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Captures the real extension, on the website's practice form, as high-resolution images for the demo video
 * (video/). Run: npm run build:e2e && npm run site && npx playwright test -c playwright.manual.config.ts demo-assets
 */
const OUT = path.resolve('video/assets');
const SITE = path.resolve('site');
const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const manifest: Record<string, unknown> = {};

test('capture the demo assets', async ({ ext, open, popupFor }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT, { recursive: true });
  const version = await ext.worker.evaluate(() => chrome.runtime.getManifest().version);
  await ext.worker.evaluate(
    (v) =>
      chrome.storage.local.set({
        'dd:settings': { onboarded: true, lastSeenVersion: v, cardWarningAck: true },
      }),
    version,
  );
  // Serve the built website through the test server so the page looks exactly as it does online.
  await ext.context.route('**/practice-live.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(SITE, 'practice.html'), 'utf8') }),
  );
  await ext.context.route('**/assets/**', (route) => {
    const file = path.join(SITE, new URL(route.request().url()).pathname);
    if (!fs.existsSync(file)) return route.continue();
    return route.fulfill({
      contentType: MIME[path.extname(file)] ?? 'application/octet-stream',
      body: fs.readFileSync(file),
    });
  });

  const page = await open('/practice-live.html');
  // One tall viewport, so no screenshot ever resizes the window (which would make the extension rescan).
  await page.setViewportSize({ width: 1000, height: 3450 });
  await page.addStyleTag({ content: 'html { scrollbar-width: none; }' });
  await page.waitForTimeout(500);

  // ---- the page, before
  await page.screenshot({ path: path.join(OUT, 'page-empty.png') });
  const inputs = await page.evaluate(() => {
    const out: Record<string, Rect & { label: string }> = {};
    for (const el of document.querySelectorAll<HTMLInputElement>('form.practice input, form.practice select')) {
      if (!el.id && !el.name) continue;
      const r = el.getBoundingClientRect();
      const label = el.labels?.[0]?.textContent?.trim() ?? el.getAttribute('aria-label') ?? '';
      out[el.id || el.name] = { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height, label };
    }
    return out;
  });
  const pageSize = await page.evaluate(() => ({
    w: document.documentElement.scrollWidth,
    h: document.documentElement.scrollHeight,
  }));
  manifest.page = pageSize;
  manifest.inputs = inputs;
  const sections = await page.evaluate(() =>
    [...document.querySelectorAll('form.practice fieldset')].map((f) => {
      const r = f.getBoundingClientRect();
      return {
        legend: f.querySelector('legend')?.textContent ?? '',
        x: r.x + scrollX,
        y: r.y + scrollY,
        w: r.width,
        h: r.height,
      };
    }),
  );
  manifest.sections = sections;

  // ---- the popup
  const popup = await popupFor(page);
  await popup.setViewportSize({ width: 400, height: 560 });
  const toTop = (): Promise<void> => popup.evaluate(() => void document.querySelector('.scroll-area')?.scrollTo(0, 0));
  await expect(popup.getByTestId('field-row').first()).toBeVisible();
  await popup.waitForTimeout(2600); // the logo's one-time animation comes to rest
  await toTop();
  await popup.screenshot({ path: path.join(OUT, 'popup-list.png') });

  const popupRects = async (): Promise<Record<string, Rect>> =>
    popup.evaluate(() => {
      const out: Record<string, Rect> = {};
      const add = (k: string, el: Element | null): void => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        out[k] = { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      for (const row of document.querySelectorAll('[data-testid=field-row]')) {
        add(`row:${row.querySelector('label span')?.textContent ?? ''}`, row);
      }
      for (const b of document.querySelectorAll('button'))
        add(`btn:${b.textContent?.trim().replace(/\s+/g, ' ') ?? ''}`, b);
      add('footer', document.querySelector('footer'));
      return out;
    });
  manifest.popupRects = await popupRects();

  // ---- hover a row: the field is outlined on the page
  const hoverLabels = ['Mobile number', 'Date of receipt'];
  for (const [i, label] of hoverLabels.entries()) {
    const row = popup.locator('[data-testid=field-row]', {
      has: popup.locator('label span', { hasText: new RegExp(`^${label}$`) }),
    });
    await row.hover();
    await page.waitForTimeout(700);
    await popup.screenshot({ path: path.join(OUT, `popup-hover-${i}.png`) });
    await page.screenshot({ path: path.join(OUT, `page-hover-${i}.png`) });
  }
  await popup.mouse.move(390, 20);
  await page.waitForTimeout(400);

  // ---- fill
  const fillBtn = popup.getByRole('button', { name: /Fill selected/ });
  await fillBtn.click();
  await expect(popup.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);
  await popup.waitForTimeout(1200);
  await popup.mouse.move(390, 20);
  await toTop();
  await popup.screenshot({ path: path.join(OUT, 'popup-filled.png') });
  manifest.popupRectsFilled = await popupRects();
  await page.screenshot({ path: path.join(OUT, 'page-filled.png') });
  manifest.values = await page.evaluate(() => {
    const out: Record<string, string> = {};
    for (const el of document.querySelectorAll<HTMLInputElement>('form.practice input, form.practice select')) {
      if (el.id) out[el.id] = el.type === 'password' ? `(${el.value.length} characters)` : el.value;
    }
    return out;
  });
  manifest.toast = await popup.getByTestId('toast').innerText();

  // ---- undo
  await popup.getByRole('button', { name: 'Undo last fill' }).click();
  await popup.waitForTimeout(900);
  await popup.mouse.move(390, 20);
  await popup.screenshot({ path: path.join(OUT, 'popup-undone.png') });

  // ---- verification code into six boxes
  await popup.getByLabel('Verification code').fill('482913');
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: path.join(OUT, 'popup-otp-typed.png') });
  await popup.getByRole('button', { name: 'Fill code' }).click();
  await expect(popup.getByTestId('toast')).toContainText('Verification code entered');
  await popup.waitForTimeout(900);
  await popup.mouse.move(390, 20);
  await popup.screenshot({ path: path.join(OUT, 'popup-otp-done.png') });
  await page.screenshot({ path: path.join(OUT, 'page-otp-done.png') });

  // ---- your own inbox: you+name123@...
  await ext.worker.evaluate(() =>
    chrome.storage.local.get('dd:settings').then((r) =>
      chrome.storage.local.set({
        'dd:settings': { ...(r['dd:settings'] as object), emailAlias: { enabled: true, address: 'you@gmail.com' } },
      }),
    ),
  );
  await page.waitForTimeout(600);
  await popup.getByRole('button', { name: /Fill selected/ }).click();
  await expect(popup.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);
  await popup.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, 'page-alias.png') });
  manifest.aliasEmail = await page.inputValue('#pf-email');
  manifest.dates = {
    receipt: await page.inputValue('#pf-receipt'),
    dob: await page.inputValue('#pf-dob2'),
    time: await page.inputValue('#pf-time'),
  };

  // ---- the one-time card warning
  await ext.worker.evaluate(() =>
    chrome.storage.local
      .get('dd:settings')
      .then((r) =>
        chrome.storage.local.set({ 'dd:settings': { ...(r['dd:settings'] as object), cardWarningAck: false } }),
      ),
  );
  await popup.waitForTimeout(600);
  await popup.getByRole('button', { name: 'Fill all' }).click();
  await expect(popup.getByRole('dialog')).toBeVisible();
  await popup.waitForTimeout(700);
  await popup.screenshot({ path: path.join(OUT, 'popup-card-warning.png') });

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
});
