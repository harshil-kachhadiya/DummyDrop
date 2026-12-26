import axe from 'axe-core';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

type Ext = { worker: { evaluate: <T, A = undefined>(fn: (a: A) => Promise<T>, a?: A) => Promise<T> } };

/** Inject the floating shell into `page`, as a click on the toolbar icon would (E2E build has host access). */
async function showFloating(ext: Ext, page: Page): Promise<void> {
  await page.bringToFront();
  await ext.worker.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: t!.id as number }, files: ['/floating-shell.js'] });
  });
}

const uiFrame = (page: Page) => page.frames().find((f) => f.url().includes('floating.html'));

const shell = (page: Page) => ({
  host: page.locator('dummydrop-floating'),
  panel: page.locator('dummydrop-floating .panel'),
  launcher: page.locator('dummydrop-floating .launcher'),
  bar: page.locator('dummydrop-floating .bar'),
});

/** Store settings, show the window, and wait until its embedded UI has scanned the page. */
async function prepare(ext: Ext, page: Page, settings: Record<string, unknown> = {}): Promise<void> {
  await ext.worker.evaluate((s) => chrome.storage.local.set({ 'dd:settings': { onboarded: true, ...s } }), settings);
  await showFloating(ext, page);
  await expect(shell(page).panel).toBeVisible();
  await expect.poll(() => Boolean(uiFrame(page)), { timeout: 8000 }).toBe(true);
  await expect(uiFrame(page)!.getByTestId('field-row').first()).toBeVisible({ timeout: 8000 });
}

const storedPosition = (ext: Ext) =>
  ext.worker.evaluate(
    async () => (await chrome.storage.local.get('dd:floating'))['dd:floating'] as { x: number; y: number } | undefined,
  );

test.describe('floating window: feasibility on hostile pages', () => {
  test('embeds the UI, finds the page tab, scans the page and fills it', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    await expect(page.locator('dummydrop-floating')).toHaveCount(1);
    const ui = uiFrame(page)!;
    // The window must not list its own controls as page fields.
    const labels = await ui.locator('[data-testid=field-row] label span:first-child').allTextContents();
    expect(labels).toContain('First name');
    expect(labels.some((l) => /Data source|Active profile|Keep open/i.test(l))).toBe(false);

    await ui.getByRole('button', { name: 'Fill all' }).click();
    await ui.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(ui.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);
    expect(await page.inputValue('#email')).toContain('@');
  });

  test('works on a page whose security policy forbids all frames', async ({ ext, open }) => {
    const page = await open('/strict-csp.html');
    await prepare(ext, page);
  });

  test('survives a page that hides divs, buttons and iframes and swallows events', async ({ ext, open }) => {
    const page = await open('/hostile.html');
    await prepare(ext, page);
    const style = await shell(page).host.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { display: cs.display, position: cs.position, width: cs.width, opacity: cs.opacity };
    });
    expect(style).toEqual({ display: 'block', position: 'fixed', width: '0px', opacity: '1' });
    const box = await shell(page).panel.boundingBox();
    expect(box && box.width > 200 && box.height > 200).toBe(true);
  });
});

test.describe('floating window: behaviour', () => {
  test('collapses to an icon, and the icon opens it again', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    const s = shell(page);
    await expect(s.launcher).toBeHidden();
    await s.bar.getByRole('button', { name: 'Collapse to icon' }).click();
    await expect(s.panel).toBeHidden();
    await expect(s.launcher).toBeVisible();
    await s.launcher.click();
    await expect(s.panel).toBeVisible();
    await expect(s.launcher).toBeHidden();
    // The embedded UI was kept, not reloaded.
    await expect(uiFrame(page)!.getByTestId('field-row').first()).toBeVisible();
  });

  test('injecting again toggles it (so the shortcut works like a switch)', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    await showFloating(ext, page);
    await expect(shell(page).panel).toBeHidden();
    await expect(shell(page).launcher).toBeVisible();
    await showFloating(ext, page);
    await expect(shell(page).panel).toBeVisible();
    await expect(shell(page).host).toHaveCount(1);
  });

  test('the icon can be dragged anywhere, a drag does not open it, and the spot is remembered', async ({
    ext,
    open,
  }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    const s = shell(page);
    await s.bar.getByRole('button', { name: 'Collapse to icon' }).click();
    const before = (await s.launcher.boundingBox())!;
    await page.mouse.move(before.x + 20, before.y + 20);
    await page.mouse.down();
    await page.mouse.move(before.x - 300, before.y + 220, { steps: 8 });
    await page.mouse.up();
    const after = (await s.launcher.boundingBox())!;
    expect(Math.abs(before.x - after.x - 320)).toBeLessThan(3);
    expect(Math.abs(after.y - before.y - 200)).toBeLessThan(3);
    await expect(s.panel).toBeHidden(); // dropping it is not a click
    // Remembered (stored positions are whole pixels, boxes can be fractional).
    await expect
      .poll(async () => {
        const p = await storedPosition(ext);
        return p ? Math.abs(p.x - after.x) < 1.5 && Math.abs(p.y - after.y) < 1.5 : false;
      })
      .toBe(true);

    // A click still works afterwards.
    await page.waitForTimeout(150);
    await s.launcher.click();
    await expect(s.panel).toBeVisible();

    // Close completely, bring it back (as a new click on the toolbar icon would): same place.
    await s.bar.getByRole('button', { name: 'Close FillWink' }).click();
    await expect(s.host).toHaveCount(0);
    await showFloating(ext, page);
    await expect(s.panel).toBeVisible();
    const reopened = (await s.panel.boundingBox())!;
    expect(Math.abs(reopened.x - after.x)).toBeLessThan(3);
    expect(Math.abs(reopened.y - after.y)).toBeLessThan(3);
  });

  test('the window drags by its bar and cannot be pushed off screen', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    const bar = (await shell(page).bar.boundingBox())!;
    const start = (await shell(page).panel.boundingBox())!;
    await page.mouse.move(bar.x + 100, bar.y + 12);
    await page.mouse.down();
    await page.mouse.move(bar.x - 150, bar.y + 12, { steps: 6 });
    await page.mouse.up();
    const moved = (await shell(page).panel.boundingBox())!;
    expect(Math.round(start.x - moved.x)).toBeGreaterThan(200);

    await page.mouse.move(moved.x + 100, moved.y + 12);
    await page.mouse.down();
    await page.mouse.move(-500, -500, { steps: 6 });
    await page.mouse.up();
    const corner = (await shell(page).panel.boundingBox())!;
    expect([Math.round(corner.x), Math.round(corner.y)]).toEqual([8, 8]);
  });

  test('the window moves with the keyboard from its bar', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    const before = (await shell(page).panel.boundingBox())!;
    await shell(page).bar.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    const after = (await shell(page).panel.boundingBox())!;
    expect(Math.round(before.x - after.x)).toBe(12 + 48);
    expect(Math.round(after.y)).toBe(Math.round(before.y));
  });

  test('fades while a field row is pointed at (and only then), so the page behind shows through', async ({
    ext,
    open,
  }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    const ui = uiFrame(page)!;
    const opacity = () => shell(page).panel.evaluate((el) => getComputedStyle(el).opacity);
    expect(await opacity()).toBe('1');
    await ui.getByTestId('field-row').nth(2).hover();
    await expect.poll(opacity).toBe('0.3');
    await ui.getByRole('banner').hover();
    await expect.poll(opacity).toBe('1');
    // The pointer is still over the window and every control still works while it is faded.
    await ui.getByTestId('field-row').nth(1).hover();
    await expect.poll(opacity).toBe('0.3');
    await ui.getByTestId('field-row').nth(1).getByRole('checkbox').click();
  });

  test('does not fade when that setting is off', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page, { floatingFade: false });
    await uiFrame(page)!.getByTestId('field-row').nth(2).hover();
    await page.waitForTimeout(500);
    expect(await shell(page).panel.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });

  test('stays on screen when the browser window shrinks', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    await page.setViewportSize({ width: 520, height: 420 });
    await expect
      .poll(async () => {
        const b = (await shell(page).panel.boundingBox())!;
        return b.x >= 0 && b.y >= 0 && b.x + b.width <= 520 && b.y + b.height <= 420;
      })
      .toBe(true);
    await expect(shell(page).bar.getByRole('button', { name: 'Close FillWink' })).toBeInViewport();
  });

  test('the page stays fully usable around it, and the window stays put while the page scrolls', async ({
    ext,
    open,
  }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    await page.locator('#city').scrollIntoViewIfNeeded();
    await page.locator('#city').fill('Pune');
    expect(await page.inputValue('#city')).toBe('Pune');
    const before = (await shell(page).panel.boundingBox())!;
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(250);
    const after = (await shell(page).panel.boundingBox())!;
    expect([after.x, after.y]).toEqual([before.x, before.y]);
  });

  test('unpinning inside the window closes it and restores the popup', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page, { keepOpen: true, openStyle: 'floating' });
    await uiFrame(page)!.getByRole('button', { name: 'Unpin from floating window' }).click();
    await expect(shell(page).host).toHaveCount(0);
    await expect.poll(() => ext.worker.evaluate(() => chrome.action.getPopup({}))).toMatch(/popup\.html$/);
  });

  test('scans fields inside iframes without ever listing its own window', async ({ ext, open }) => {
    const page = await open('/frames.html');
    await prepare(ext, page);
    const ui = uiFrame(page)!;
    await expect(ui.getByTestId('field-row')).toHaveCount(11, { timeout: 15_000 });
    await ui.getByRole('button', { name: 'Fill all' }).click();
    await expect(ui.getByTestId('toast')).toContainText('Filled 11 of 11');
    expect(await page.frameLocator('#cross').locator('#f_email').inputValue()).toContain('@');
  });

  test('has no WCAG AA violations inside the window (light and dark)', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    const ui = uiFrame(page)!;
    // The extension page's CSP forbids inline scripts, but the DevTools protocol is not subject to it.
    await ui.evaluate(axe.source);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      const violations = await ui.evaluate(async () => {
        type Run = Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
        const a = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Run } }).axe;
        const r = await a.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
        return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
      });
      expect(violations, scheme).toEqual([]);
    }
  });
});

test.describe('floating window: page dialogs', () => {
  test('stays usable while the page shows a modal dialog, and fills the form in it', async ({ ext, open }) => {
    const page = await open('/index.html');
    await page.evaluate(() => {
      const d = document.createElement('dialog');
      d.id = 'modal';
      d.innerHTML = '<label>City <input id="modal-city" name="city"></label>';
      document.body.append(d);
    });
    await prepare(ext, page);
    await page.evaluate(() => (document.getElementById('modal') as HTMLDialogElement).showModal());
    await expect(page.locator('#modal dummydrop-floating')).toHaveCount(1);
    // A real click: it fails if the dialog makes the window inert or covers it.
    const s = shell(page);
    await s.bar.getByRole('button', { name: 'Collapse to icon' }).click({ timeout: 4000 });
    await s.launcher.click({ timeout: 4000 });
    await expect(uiFrame(page)!.getByText('City').first()).toBeVisible({ timeout: 8000 });
    await page.evaluate(() => (document.getElementById('modal') as HTMLDialogElement).close());
    await expect(page.locator('html > dummydrop-floating')).toHaveCount(1);
    await s.bar.getByRole('button', { name: 'Collapse to icon' }).click({ timeout: 4000 });
    await expect(s.launcher).toBeVisible();
  });

  test('comes back after the page rebuilt itself and removed it', async ({ ext, open }) => {
    const page = await open('/index.html');
    await prepare(ext, page);
    await page.evaluate(() => document.querySelector('dummydrop-floating')!.remove());
    await showFloating(ext, page);
    await expect(shell(page).panel).toBeVisible();
  });
});
