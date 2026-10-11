import { expect, row, test } from './fixtures';

test.describe('dates and your own fields, on a real page', () => {
  test('writes today and saved dates in each field own format, and fills your own field', async ({
    ext,
    open,
    popupFor,
  }) => {
    await ext.worker.evaluate(() =>
      chrome.storage.local.set({
        'dd:settings': {
          onboarded: true,
          modes: { dob: 'mine' },
          values: { dob: ['21/07/1994'] },
          customFields: [
            { id: 'emp1', name: 'Employee ID', keywords: ['employee number'], values: ['E-1001'], mode: 'mine' },
          ],
        },
      }),
    );
    const page = await open('/dates.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(5);

    // Each row says what it will be filled as.
    await expect(row(popup, '(d) Date of Receipt')).toContainText('Current date');
    await expect(row(popup, 'Employee number')).toContainText('Employee ID');
    await expect(row(popup, 'Date of birth')).toContainText('Date of birth');

    await popup.getByRole('button', { name: /Fill selected/ }).click();
    await expect(popup.getByTestId('toast')).toContainText(/Filled 5 of 5/);

    const today = await page.evaluate(() => {
      const d = new Date();
      const p = (n: number) => String(n).padStart(2, '0');
      return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    });
    expect(await page.inputValue('#receipt')).toBe(today);
    expect(await page.inputValue('#dob_us')).toBe('07/21/1994');
    expect(await page.inputValue('#dob_iso')).toBe('1994-07-21');
    expect(await page.inputValue('#dob_picker')).toBe('1994-07-21');
    expect(await page.inputValue('#staff')).toBe('E-1001');
  });
});
