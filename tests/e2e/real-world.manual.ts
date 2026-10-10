import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './fixtures';

/**
 * Runs DummyDrop against real public signup and checkout forms. It only fills; it
 * never submits. Results go to DD_REPORT (default: tests/e2e/real-world-report.json).
 */
const SITES: { name: string; url: string; note: string }[] = [
  {
    name: 'Bootstrap checkout',
    url: 'https://getbootstrap.com/docs/5.3/examples/checkout/',
    note: 'checkout with card fields',
  },
  { name: 'Selenium web form', url: 'https://www.selenium.dev/selenium/web/web-form.html', note: 'mixed controls' },
  { name: 'DemoQA practice form', url: 'https://demoqa.com/automation-practice-form', note: 'React form, date picker' },
  {
    name: 'LambdaTest input form',
    url: 'https://www.lambdatest.com/selenium-playground/input-form-demo',
    note: 'signup with address and country',
  },
  {
    name: 'Guru99 registration',
    url: 'https://demo.guru99.com/test/newtours/register.php',
    note: 'contact + address + credentials',
  },
  {
    name: 'ExpandTesting register',
    url: 'https://practice.expandtesting.com/register',
    note: 'signup with confirm password',
  },
  {
    name: 'WebDriverUniversity contact',
    url: 'https://webdriveruniversity.com/Contact-Us/contactus.html',
    note: 'contact form',
  },
];

interface SiteReport {
  name: string;
  url: string;
  rows: { label: string; type: string; ticked: boolean }[];
  toast: string;
  fieldState: { id: string; type: string; value: string; valid: boolean }[];
  skipped: string[];
  error?: string;
}

const REPORT = process.env.DD_REPORT ?? 'tests/e2e/real-world-report.json';

/** Append so a failing site (which restarts the worker) doesn't lose earlier results. */
function save(entry: SiteReport): void {
  let all: SiteReport[] = [];
  try {
    all = JSON.parse(fs.readFileSync(REPORT, 'utf8')) as SiteReport[];
  } catch {
    /* first write */
  }
  fs.writeFileSync(REPORT, JSON.stringify([...all.filter((s) => s.name !== entry.name), entry], null, 2));
}

for (const site of SITES) {
  test(`${site.name} (${site.note})`, async ({ open, popupFor }) => {
    const out: SiteReport = { name: site.name, url: site.url, rows: [], toast: '', fieldState: [], skipped: [] };
    test.setTimeout(90_000);
    try {
      const page = await open('/index.html'); // placeholder tab to keep fixtures simple
      await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(2500);
      // Dismiss common cookie banners (decline / reject), never accept.
      for (const name of [/reject all/i, /decline/i, /only necessary/i]) {
        const b = page.getByRole('button', { name }).first();
        if (await b.isVisible().catch(() => false)) await b.click().catch(() => undefined);
      }
      const popup = await popupFor(page);
      await popup
        .getByTestId('field-row')
        .first()
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
      await popup.waitForTimeout(1500);
      out.rows = await popup.locator('[data-testid=field-row]').evaluateAll((els) =>
        els.map((e) => ({
          label: e.querySelector('label span')?.textContent ?? '',
          type:
            e.querySelector('button[aria-label^="Type for"]')?.textContent ??
            (e.querySelector('select') ? '(unsure)' : 'auto'),
          ticked: (e.querySelector('input[type=checkbox]') as HTMLInputElement | null)?.checked ?? false,
        })),
      );
      await page.screenshot({
        path: path.join('test-results', `real-${site.name.replace(/\W+/g, '-')}-before.png`),
        fullPage: false,
      });
      if (out.rows.length === 0)
        throw new Error(
          `no rows. popup says: ${(await popup.innerText('body')).replace(/\s+/g, ' ').slice(0, 250)}; page title: ${await page.title()}`,
        );
      await popup.getByRole('button', { name: 'Fill all' }).click({ timeout: 10_000 });
      const dialog = popup.getByRole('dialog');
      if (await dialog.isVisible().catch(() => false))
        await dialog.getByRole('button', { name: 'Fill anyway' }).click();
      await popup
        .getByTestId('toast')
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
      out.toast =
        (await popup
          .getByTestId('toast')
          .textContent()
          .catch(() => '')) ?? '';
      out.skipped = await popup.locator('[data-testid=field-row] p').allTextContents();
      out.fieldState = await page.evaluate(() => {
        const r: SiteReport['fieldState'] = [];
        for (const el of document.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
          if (
            !(el.offsetWidth || el.offsetHeight) ||
            el.type === 'hidden' ||
            el.type === 'submit' ||
            el.type === 'button'
          )
            continue;
          const v = el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : el.value;
          r.push({
            id: el.id || el.name || el.type,
            type: el.type,
            value: el.type === 'password' ? `(${v.length} chars)` : v,
            valid: el.validity.valid,
          });
        }
        return r;
      });
      await page.screenshot({
        path: path.join('test-results', `real-${site.name.replace(/\W+/g, '-')}-after.png`),
        fullPage: false,
      });
      expect(out.rows.length).toBeGreaterThan(0);
    } catch (e) {
      out.error = String(e).slice(0, 300);
      throw e;
    } finally {
      save(out);
    }
  });
}
