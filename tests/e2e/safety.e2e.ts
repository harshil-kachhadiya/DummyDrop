import { expect, row, test } from './fixtures';

test.describe('constraints, risky fields and card safety', () => {
  test('respects maxlength, pattern, step and explains every skip', async ({ open, popupFor }) => {
    const page = await open('/constraints.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(5);
    await popup.getByRole('button', { name: /Fill selected/ }).click();

    const toast = popup.getByTestId('toast');
    await expect(toast).toContainText(/Filled 3 of 5/);
    await expect(toast).toContainText('2 skipped');

    // Too-short fields are skipped with a reason, never filled with junk.
    expect(await page.inputValue('#c_email')).toBe('');
    await expect(row(popup, 'Email (max 5 chars)')).toContainText('Field allows only 5 characters');
    expect(await page.inputValue('#c_pin')).toBe('');
    await expect(row(popup, 'Pincode (4 digits only)')).toContainText(/Skipped:/);
    // Pattern forces the +91 form.
    expect(await page.inputValue('#c_phone')).toMatch(/^\+91[6-9]\d{9}$/);
    // Step 5 between 20 and 60.
    const age = Number(await page.inputValue('#c_age'));
    expect(age).toBeGreaterThanOrEqual(20);
    expect(age).toBeLessThanOrEqual(60);
    expect(age % 5).toBe(0);
    // A strong password is shortened to the limit but keeps every character class.
    const pw = await page.inputValue('#c_pw');
    expect(pw).toHaveLength(8);
    expect(pw).toMatch(/[A-Z]/);
    expect(pw).toMatch(/[a-z]/);
    expect(pw).toMatch(/\d/);
    expect(pw).toMatch(/[^A-Za-z0-9]/);
    // The browser's own validation accepts everything that was filled.
    for (const id of ['c_phone', 'c_age', 'c_pw']) {
      expect(await page.evaluate((i) => (document.getElementById(i) as HTMLInputElement).validity.valid, id), id).toBe(
        true,
      );
    }
  });

  test('banking-login fields are flagged, unticked and only filled when ticked explicitly', async ({
    open,
    popupFor,
  }) => {
    const page = await open('/risky.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(3);
    await expect(popup.locator('[data-testid=field-row]').filter({ hasText: 'Sign-in' })).toHaveCount(2);
    await expect(row(popup, 'Customer ID').getByRole('checkbox')).not.toBeChecked();
    await expect(row(popup, 'Password').getByRole('checkbox')).not.toBeChecked();
    await expect(row(popup, 'Newsletter email').getByRole('checkbox')).toBeChecked();

    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toBeVisible();
    expect(await page.inputValue('#cust')).toBe('');
    expect(await page.inputValue('#pw')).toBe('');
    expect(await page.inputValue('#news')).toContain('@');
    await expect(row(popup, 'Password')).toContainText('Looks like a real login field');

    // Ticking it yourself is the explicit opt-in.
    await row(popup, 'Password').getByRole('checkbox').check();
    await popup.getByRole('button', { name: /Fill selected/ }).click();
    await expect.poll(() => page.inputValue('#pw')).not.toBe('');
  });

  test('warns once before card fields, and Cancel fills nothing', async ({ open, popupFor }) => {
    const page = await open('/index.html');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await popup.getByRole('button', { name: 'Fill all' }).click();
    const dialog = popup.getByRole('dialog');
    await expect(dialog).toContainText('Test card numbers only');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(await page.inputValue('#cardnumber')).toBe('');
    expect(await page.inputValue('#email')).toBe('');

    await popup.getByRole('button', { name: 'Fill all' }).click();
    await dialog.getByRole('button', { name: 'Fill anyway' }).click();
    await expect(popup.getByTestId('toast')).toBeVisible();
    expect(await page.inputValue('#cardnumber')).toMatch(/^\d{16}$/);

    // Acknowledged: no second warning.
    await popup.getByRole('button', { name: 'Undo last fill' }).click();
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText(/Filled/);
    await expect(dialog).toBeHidden();
  });
});
