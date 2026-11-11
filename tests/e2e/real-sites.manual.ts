import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test } from './fixtures';

/**
 * Runs DummyDrop against many real public sign-up, checkout and practice forms and records what it detected and
 * what it filled. It only scans and fills: it never submits, and any form POST is blocked. Run with:
 *
 *   npm run build:e2e && npx playwright test -c playwright.manual.config.ts real-sites
 *
 * Results go to test-results/real-sites-report.json (override with DD_REPORT). Limit with DD_SITES="name1,name2".
 */
interface Site {
  name: string;
  url: string;
}
const SITES = JSON.parse(fs.readFileSync(path.resolve('tests/e2e/real-sites.json'), 'utf8')) as Site[];
const ONLY = (process.env.DD_SITES ?? '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const REPORT = process.env.DD_REPORT ?? 'test-results/real-sites-report.json';

interface Row {
  label: string;
  /** What DummyDrop decided (button text), or "(unsure)" when it asks the user. */
  type: string;
  confidence: string;
  ticked: boolean;
  meta: string;
  outcome: string;
}
interface Field {
  tag: string;
  inputType: string;
  name: string;
  id: string;
  placeholder: string;
  label: string;
  value: string;
  valid: boolean;
  required: boolean;
}
interface Report {
  name: string;
  url: string;
  status: 'ok' | 'blocked' | 'no-fields' | 'error';
  title: string;
  note?: string;
  rows: Row[];
  fields: Field[];
  toast: string;
  postsBlocked: number;
}

function save(entry: Report): void {
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  let all: Report[] = [];
  try {
    all = JSON.parse(fs.readFileSync(REPORT, 'utf8')) as Report[];
  } catch {
    /* first write */
  }
  fs.writeFileSync(REPORT, JSON.stringify([...all.filter((s) => s.name !== entry.name), entry], null, 2));
}

const BLOCK_PAGE = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha/i;

async function readFields(page: Page): Promise<Field[]> {
  return page.evaluate(() => {
    const out: Field[] = [];
    const seen = new Set<Element>();
    const walk = (root: ParentNode): void => {
      for (const el of root.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
        if (seen.has(el)) continue;
        seen.add(el);
        const t = el.type;
        if (['hidden', 'submit', 'button', 'image', 'reset', 'file'].includes(t)) continue;
        if (!(el.offsetWidth || el.offsetHeight)) continue;
        const lab =
          (el.labels && el.labels[0]?.textContent) ||
          el.getAttribute('aria-label') ||
          el.closest('label')?.textContent ||
          '';
        const v = t === 'checkbox' || t === 'radio' ? String(el.checked) : el.value;
        out.push({
          tag: el.tagName.toLowerCase(),
          inputType: t,
          name: el.name || '',
          id: el.id || '',
          placeholder: el.placeholder || '',
          label: lab.replace(/\s+/g, ' ').trim().slice(0, 80),
          value: t === 'password' ? `(${v.length} chars)` : v.slice(0, 120),
          valid: el.validity.valid,
          required: el.required,
        });
      }
      for (const host of root.querySelectorAll('*')) if (host.shadowRoot) walk(host.shadowRoot);
    };
    walk(document);
    return out;
  });
}

for (const site of SITES) {
  if (ONLY.length > 0 && !ONLY.some((o) => site.name.toLowerCase().includes(o))) continue;
  test(site.name, async ({ ext, open, popupFor }) => {
    test.setTimeout(120_000);
    const report: Report = {
      name: site.name,
      url: site.url,
      status: 'error',
      title: '',
      rows: [],
      fields: [],
      toast: '',
      postsBlocked: 0,
    };
    try {
      await ext.worker.evaluate(() =>
        chrome.storage.local.set({
          'dd:settings': { onboarded: true, cardWarningAck: true, lastSeenVersion: '9.9.9' },
        }),
      );
      const page = await open('/index.html');
      // Never let a form leave the machine, whatever happens.
      await page.route('**/*', (route) => {
        const r = route.request();
        if (r.method() === 'POST' && r.resourceType() === 'document') {
          report.postsBlocked += 1;
          return route.abort();
        }
        return route.continue();
      });
      await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(3500);
      report.title = await page.title();
      if (BLOCK_PAGE.test(report.title)) {
        report.status = 'blocked';
        report.note = 'bot challenge';
        return;
      }
      for (const name of [/reject all/i, /decline/i, /only necessary/i, /necessary only/i]) {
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
      const rowCount = await popup.locator('[data-testid=field-row]').count();
      if (rowCount === 0) {
        report.status = 'no-fields';
        report.note = (await popup.innerText('body')).replace(/\s+/g, ' ').slice(0, 200);
        return;
      }

      await popup.getByRole('button', { name: 'Fill all' }).click({ timeout: 10_000 });
      const dialog = popup.getByRole('dialog');
      if (await dialog.isVisible().catch(() => false))
        await dialog.getByRole('button', { name: 'Fill anyway' }).click();
      await popup
        .getByTestId('toast')
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
      await popup.waitForTimeout(800);
      report.toast = (
        (await popup
          .getByTestId('toast')
          .textContent()
          .catch(() => '')) ?? ''
      ).slice(0, 160);
      report.rows = await popup.locator('[data-testid=field-row]').evaluateAll((els) =>
        els.map((e) => {
          const typeBtn = e.querySelector('button[aria-label^="Type for"]');
          return {
            label: e.querySelector('label span')?.textContent ?? '',
            type: typeBtn?.textContent ?? (e.querySelector('select') ? '(unsure)' : 'auto'),
            confidence: e.querySelector('[role=img][aria-label^="Detection"]')?.getAttribute('aria-label') ?? '',
            ticked: (e.querySelector('input[type=checkbox]') as HTMLInputElement | null)?.checked ?? false,
            meta: e.querySelector('label span:nth-of-type(2), label > span:last-child')?.textContent ?? '',
            outcome: e.querySelector(':scope > p')?.textContent ?? '',
          };
        }),
      );
      report.fields = await readFields(page);
      report.status = 'ok';
    } catch (e) {
      report.status = 'error';
      report.note = String(e).slice(0, 240);
    } finally {
      save(report);
    }
  });
}
