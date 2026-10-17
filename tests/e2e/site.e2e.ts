import axe from 'axe-core';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * The website (site/) in a real browser: no requests to other origins, nothing wider than the screen, WCAG AA in both
 * themes, a working skip link and FAQ. Set DD_SHOTS=<folder> to also save screenshots of every page.
 */
const SITE = path.resolve('site');
const PAGES = [
  'index',
  'how-it-works',
  'getting-started',
  'guides',
  'form-filler-for-testing',
  'test-data-india',
  'test-card-numbers',
  'whats-new',
  'practice',
  'permissions',
  'privacy',
  'terms',
  'support',
  '404',
];
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml',
};

let server: http.Server;
let base = '';

test.use({ channel: process.env.DD_BROWSER ?? 'chrome', headless: true });

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    if (rel.includes('..')) rel = '404.html';
    let file = path.join(SITE, rel);
    let status = 200;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(SITE, '404.html');
      status = 404;
    }
    res.writeHead(status, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const url = (slug: string): string => `${base}${slug === 'index' ? '' : `${slug}.html`}`;

async function violations(page: Page): Promise<string[]> {
  await page.evaluate(axe.source);
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> };
      }
    ).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }),
  );
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`);
}

test.describe('website', () => {
  test('every page loads cleanly and only ever talks to its own origin', async ({ page }) => {
    const foreign: string[] = [];
    const problems: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith(base) && !r.url().startsWith('data:')) foreign.push(r.url());
    });
    page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') problems.push(`console ${m.type()}: ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('response', (r) => {
      if (r.status() >= 400 && !r.url().endsWith('/__missing__')) problems.push(`HTTP ${r.status()}: ${r.url()}`);
    });
    for (const slug of PAGES.filter((s) => s !== '404')) {
      const res = await page.goto(url(slug));
      expect(res?.status(), slug).toBe(200);
      await page.waitForLoadState('load');
      // images below the fold are lazy: scroll through so any broken one is requested
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 30));
        }
      });
      const broken = await page.evaluate(() =>
        [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src),
      );
      expect(broken, `${slug}: broken images`).toEqual([]);
    }
    expect(foreign).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('a missing page shows the 404 page, and its links and styles work from any depth', async ({ page }) => {
    // The 404 page declares <base href="<siteUrl>">. That address is not live from here, so serve it from site/.
    const config = JSON.parse(fs.readFileSync('site-src/config.json', 'utf8')) as { siteUrl: string };
    const requested: string[] = [];
    await page.route(`${config.siteUrl}**`, (route) => {
      const rel = new URL(route.request().url()).pathname.slice(new URL(config.siteUrl).pathname.length);
      requested.push(rel);
      return route.fulfill({
        status: 200,
        contentType: TYPES[path.extname(rel)] ?? 'text/html; charset=utf-8',
        body: fs.readFileSync(path.join(SITE, rel || 'index.html')),
      });
    });
    const res = await page.goto(`${base}no/such/page`);
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page does not exist.');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.site-header')!).borderBottomWidth)).toBe(
      '1px',
    );
    expect(requested).toContain('assets/styles.css');
    await page.getByRole('link', { name: 'Go to the home page' }).click();
    await expect(page).toHaveURL(config.siteUrl + 'index.html');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Fill only the form fields you choose');
  });

  for (const width of [320, 375, 768, 1280]) {
    test(`nothing is wider than the screen at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const slug of PAGES) {
        await page.goto(url(slug));
        const overflow = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          wide: [...document.querySelectorAll('body *')]
            .filter((e) => !e.closest('.table-wrap') && e.getBoundingClientRect().right > window.innerWidth + 1)
            .slice(0, 3)
            .map((e) => `${e.tagName}.${e.className}`),
        }));
        expect(overflow, `${slug} at ${width}px`).toEqual({ page: 0, wide: [] });
      }
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    for (const [label, size] of [
      ['desktop', { width: 1280, height: 900 }],
      ['phone', { width: 375, height: 800 }],
    ] as const) {
      test(`has no accessibility violations (${scheme}, ${label})`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        const shots = process.env.DD_SHOTS;
        if (shots) fs.mkdirSync(shots, { recursive: true });
        for (const slug of PAGES) {
          await page.goto(url(slug));
          expect(await violations(page), `${slug} (${scheme}, ${label})`).toEqual([]);
          if (shots)
            await page.screenshot({ path: path.join(shots, `${slug}-${scheme}-${label}.png`), fullPage: true });
        }
      });
    }
  }

  test('the skip link is the first stop and moves focus into the page', async ({ page }) => {
    await page.goto(url('privacy'));
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    await page.keyboard.press('Tab');
    // The next stop is inside <main>, not back in the header.
    expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true);
  });

  test('the FAQ opens from the keyboard, and links open the right question', async ({ page }) => {
    await page.goto(url('support'));
    const item = page.locator('details:has(#faq-data)');
    const summary = item.locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(item).toHaveAttribute('open', '');
    await expect(item.locator('.answer')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(item).not.toHaveAttribute('open', '');

    // Deep link from the Get started page.
    await page.goto(`${url('support')}#faq-iframe`);
    const linked = page.locator('details:has(#faq-iframe)');
    await expect(linked).toHaveAttribute('open', '');
    await expect(linked.locator('.answer')).toBeInViewport();
    await expect(linked.locator('summary')).toBeInViewport(); // the question stays visible above its answer
  });

  test('the table of contents jumps to the right heading', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url('privacy'));
    await page
      .getByRole('navigation', { name: 'On this page' })
      .getByRole('link', { name: '3. What DummyDrop handles' })
      .click();
    await expect(page.locator('#handled')).toBeInViewport();
  });

  test('wide tables scroll on a phone instead of breaking the layout, and can be reached by keyboard', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(url('privacy'));
    const wrap = page.getByRole('region', { name: 'Information DummyDrop handles' });
    await wrap.focus();
    await expect(wrap).toBeFocused();
    const scrolls = await wrap.evaluate((e) => e.scrollWidth > e.clientWidth);
    expect(scrolls).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
  });

  test('prints the legal pages without the site chrome', async ({ page }) => {
    await page.goto(url('terms'));
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.site-header')).toBeHidden();
    await expect(page.locator('.toc')).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});
