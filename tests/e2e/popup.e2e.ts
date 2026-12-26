import AxeBuilder from '@axe-core/playwright';
import { expect, row, test } from './fixtures';

test.describe('popup states', () => {
  test('first run shows the 3-step welcome, then the field list', async ({ open, popupFor }) => {
    const popup = await popupFor(await open('/index.html'), { onboarded: false });
    await expect(popup.getByText('Find every field')).toBeVisible();
    await popup.getByRole('button', { name: 'Next' }).click();
    await expect(popup.getByText('You choose what gets filled')).toBeVisible();
    await popup.getByRole('button', { name: 'Next' }).click();
    await expect(popup.getByText(/Nothing leaves your browser/)).toBeVisible();
    await popup.getByRole('button', { name: 'Get started' }).click();
    await expect(popup.getByTestId('field-row').first()).toBeVisible();
  });

  test('explains restricted pages and PDFs instead of failing', async ({ open, popupFor }) => {
    const page = await open('/index.html');
    const restricted = await popupFor(page, { url: 'chrome://extensions/' });
    await expect(restricted.getByText("Browsers don't allow extensions here")).toBeVisible();
    await expect(restricted.getByRole('button', { name: /Fill/ })).toHaveCount(0);
    const pdf = await popupFor(page, { url: 'https://example.com/form.pdf' });
    await expect(pdf.getByText("PDFs can't be filled")).toBeVisible();
  });

  test('blocked sites show a clear state with a one-click way back', async ({ ext, open, popupFor }) => {
    await ext.worker.evaluate(() =>
      chrome.storage.local.set({
        'dd:settings': { siteRules: { mode: 'blocklist', blocklist: ['localhost'], allowlist: [] } },
      }),
    );
    const popup = await popupFor(await open('/index.html'));
    await expect(popup.getByText('FillWink is off for localhost')).toBeVisible();
    await popup.getByRole('button', { name: 'Allow on this site' }).click();
    await expect(popup.getByTestId('field-row').first()).toBeVisible();
  });

  test('an unrecognised field asks for a type, and the choice is remembered for the site', async ({
    open,
    popupFor,
  }) => {
    const page = await open('/index.html');
    const first = await popupFor(page);
    await first.getByTestId('field-row').first().waitFor();
    await row(first, 'Mystery field').getByRole('combobox').selectOption('city');
    await expect(row(first, 'Mystery field').getByRole('checkbox')).toBeChecked();
    await first.getByRole('button', { name: 'Fill all' }).click();
    await first.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(first.getByTestId('toast')).toBeVisible();
    expect((await page.inputValue('#mystery')).length).toBeGreaterThan(1);
    await first.close();

    // A fresh popup on the same site remembers it.
    const second = await popupFor(page);
    await second.getByTestId('field-row').first().waitFor();
    await expect(row(second, 'Mystery field').getByText('Saved')).toBeVisible();
    await expect(
      row(second, 'Mystery field').getByRole('button', { name: /Type for Mystery field: City/ }),
    ).toBeVisible();
  });

  test('hovering a row outlines the field on the page; hovering the field highlights the row', async ({
    open,
    popupFor,
  }) => {
    const page = await open('/index.html');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await row(popup, 'Email address').hover();
    await expect(page.locator('dummydrop-highlight')).toHaveCount(1);
    const box = await page.locator('dummydrop-highlight').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { fixed: getComputedStyle(el).position, z: getComputedStyle(el).zIndex, w: r.width };
    });
    expect(box.fixed).toBe('fixed');
    expect(Number(box.z)).toBeGreaterThan(1_000_000);
    // The overlay lives in a closed shadow root, so page scripts can't reach or restyle it.
    expect(await page.locator('dummydrop-highlight').evaluate((el) => (el as HTMLElement).shadowRoot)).toBeNull();

    await page.hover('#last_name');
    await expect(row(popup, 'Last name')).toHaveClass(/bg-accent-soft/);
  });

  test('the toast offers Undo and reports skips with a reason', async ({ open, popupFor }) => {
    const page = await open('/constraints.html');
    const popup = await popupFor(page);
    await popup.getByRole('button', { name: /Fill selected/ }).click();
    const toast = popup.getByTestId('toast');
    await expect(toast).toContainText('Filled 3 of 5');
    await expect(popup.locator('[aria-live=polite]')).toContainText('Filled 3 of 5');
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => page.inputValue('#c_phone')).toBe('');
    await expect(popup.getByTestId('toast')).toContainText('Restored 3 fields');
  });
});

test.describe('theme, motion and accessibility', () => {
  test('follows the OS theme, and a forced theme wins', async ({ ext, open, popupFor }) => {
    const page = await open('/index.html');
    const popup = await popupFor(page);
    await popup.emulateMedia({ colorScheme: 'dark' });
    await popup.getByTestId('field-row').first().waitFor();
    const bg = () => popup.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(await bg()).toBe('rgb(20, 21, 26)');
    await popup.emulateMedia({ colorScheme: 'light' });
    expect(await bg()).toBe('rgb(255, 255, 255)');
    await ext.worker.evaluate(async () => {
      const cur = ((await chrome.storage.local.get('dd:settings'))['dd:settings'] ?? {}) as object;
      await chrome.storage.local.set({ 'dd:settings': { ...cur, theme: 'dark' } });
    });
    await expect(popup.locator('html')).toHaveClass(/dark/);
    expect(await bg()).toBe('rgb(20, 21, 26)'); // still light OS, forced dark
  });

  test('the logo animates once on open, and rests as a static logo under reduced motion', async ({
    open,
    popupFor,
  }) => {
    const popup = await popupFor(await open('/index.html'));
    const tick = popup.locator('header .dd-logo .tick2');
    await expect(tick).toHaveCount(1);
    expect(await tick.evaluate((el) => getComputedStyle(el).animationName)).toBe('dd-tick');
    // Once it has played it comes to rest fully drawn (the finished logo).
    await expect.poll(() => tick.evaluate((el) => getComputedStyle(el).opacity), { timeout: 4000 }).toBe('1');
    await expect.poll(() => tick.evaluate((el) => parseFloat(getComputedStyle(el).strokeDashoffset))).toBe(0);
    await popup.emulateMedia({ reducedMotion: 'reduce' });
    for (const part of ['.tick1', '.tick2']) {
      expect(await popup.locator(`header .dd-logo ${part}`).evaluate((el) => getComputedStyle(el).animationName)).toBe(
        'none',
      );
    }
    expect(await tick.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });

  test('reduced motion turns animations and transitions off', async ({ open, popupFor }) => {
    const popup = await popupFor(await open('/index.html'));
    await popup.emulateMedia({ reducedMotion: 'reduce' });
    await popup.getByTestId('field-row').first().waitFor();
    const d = await popup
      .getByRole('button', { name: 'Fill all' })
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
    expect(d).toBeLessThan(0.001);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`popup has no WCAG AA violations (${scheme})`, async ({ open, popupFor }) => {
      const page = await open('/index.html');
      const popup = await popupFor(page);
      await popup.emulateMedia({ colorScheme: scheme });
      await popup.getByTestId('field-row').first().waitFor();
      // Include the toast and the warning dialog states.
      await popup.getByRole('button', { name: 'Fill all' }).click();
      await expect(popup.getByRole('dialog')).toBeVisible();
      await popup.waitForTimeout(400); // let the 140ms fade-in finish before measuring contrast
      let results = await new AxeBuilder({ page: popup }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual(
        [],
      );
      await popup.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
      await expect(popup.getByTestId('toast')).toBeVisible();
      await popup.waitForTimeout(250);
      results = await new AxeBuilder({ page: popup }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual(
        [],
      );
    });
  }
});
