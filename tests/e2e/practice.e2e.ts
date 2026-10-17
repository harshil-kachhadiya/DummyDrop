import fs from 'node:fs';
import { expect, row, test } from './fixtures';

/** The website's practice form, filled by the real extension (the page is served through the test server). */
test.describe('practice form on the website', () => {
  test('fills the whole form, in each field own format, and helps with the code boxes', async ({
    ext,
    open,
    popupFor,
  }) => {
    await ext.worker.evaluate(() =>
      chrome.storage.local.set({
        'dd:settings': {
          onboarded: true,
          lastSeenVersion: '9.9.9',
          cardWarningAck: true,
          emailAlias: { enabled: true, address: 'me@gmail.com' },
          customFields: [
            { id: 'emp1', name: 'Employee ID', keywords: ['employee number'], values: ['E-1001'], mode: 'mine' },
          ],
        },
      }),
    );
    // The site is built into site/; serve it as a test page so the real extension can act on it.
    await ext.context.route('**/practice-live.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: fs.readFileSync('site/practice.html', 'utf8') }),
    );
    const page = await open('/practice-live.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row').first()).toBeVisible();
    await expect(row(popup, 'Employee number')).toContainText('Employee ID');
    await expect(row(popup, 'Date of receipt')).toContainText('Current date');

    await popup.getByRole('button', { name: /Fill selected/ }).click();
    await expect(popup.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);

    expect(await page.inputValue('#pf-email')).toMatch(/^me\+[a-z]+\d{3}@gmail\.com$/);
    expect(await page.inputValue('#pf-mobile')).toMatch(/^[6-9]\d{9}$/);
    expect(await page.inputValue('#pf-pin')).toMatch(/^[1-9]\d{5}$/);
    expect(await page.inputValue('#pf-staff')).toBe('E-1001');
    expect(await page.inputValue('#pf-dob')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await page.inputValue('#pf-dob2')).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    const today = await page.evaluate(() => {
      const d = new Date();
      const p = (n: number) => String(n).padStart(2, '0');
      return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    });
    expect(await page.inputValue('#pf-receipt')).toBe(today);
    expect(await page.inputValue('#pf-time')).toMatch(/^\d{2}:\d{2}$/);
    expect(await page.inputValue('#pf-card')).toMatch(/^\d[\d ]{14,18}$/);
    expect(await page.inputValue('#pf-cvv')).toMatch(/^\d{3}$/);

    // The verification boxes: one character each.
    await popup.getByLabel('Verification code').fill('482913');
    await popup.getByRole('button', { name: 'Fill code' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Verification code entered');
    for (const [i, ch] of [...'482913'].entries()) expect(await page.inputValue(`[name=otp${i + 1}]`)).toBe(ch);
  });
});
