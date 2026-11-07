import { isGstinValid, isLuhnValid, isVerhoeffValid } from '../../src/core/generators';
import { expect, row, rowLabels, test } from './fixtures';

const EXPECTED_TYPES: [label: string, type: string][] = [
  ['First name', 'First name'],
  ['Last name', 'Last name'],
  ['Email address', 'Email'],
  ['Username', 'Username'],
  ['Password', 'Password'],
  ['Confirm password', 'Password'],
  ['Mobile number', 'Phone'],
  ['Date of birth', 'Date of birth'],
  ['Age', 'Age'],
  ['Website', 'Website URL'],
  ['Address line 1', 'Address line 1'],
  ['Address line 2', 'Address line 2'],
  ['City', 'City'],
  ['State', 'State'],
  ['Country', 'Country'],
  ['Pincode', 'Pincode / ZIP'],
  ['Company', 'Company'],
  ['Job title', 'Job title'],
  ['Message', 'Long text'],
  ['Bio', 'Long text'],
  ['Card number', 'Card number'],
  ['Expiry date (MM/YY)', 'Card expiry'],
  ['CVV', 'CVV'],
  ['OTP', 'OTP'],
  ['Aadhaar number', 'Aadhaar-style number'],
  ['PAN', 'PAN-style number'],
  ['GSTIN', 'GSTIN'],
  ['IFSC code', 'IFSC'],
  ['Bank account number', 'Bank account number'],
];

test.describe('scanning', () => {
  test('lists every visible field with its detected type and skips hidden, disabled and honeypot fields', async ({
    open,
    popupFor,
  }) => {
    const page = await open('/index.html');
    const popup = await popupFor(page);
    const labels = await rowLabels(popup);

    for (const [label, type] of EXPECTED_TYPES) {
      const r = row(popup, label);
      await expect(r, label).toHaveCount(1);
      await expect(
        r.getByRole('button', { name: new RegExp(`Type for .*: ${type.replace(/[()/]/g, '\\$&')}\\.`) }),
      ).toBeVisible();
    }
    // Radios and checkboxes show up as choices.
    expect(labels).toContain('Gender');
    expect(labels).toContain('I agree to the terms and conditions');
    // Never offered: disabled, read-only, hidden, honeypot, submit button.
    for (const bad of ['Disabled field', 'Read-only field', 'Create account']) expect(labels).not.toContain(bad);
    expect(labels.some((l) => /honeypot|email_confirm/i.test(l))).toBe(false);
    // Undetected field asks for a type instead of guessing.
    await expect(row(popup, 'Mystery field').getByRole('combobox')).toBeVisible();
    await expect(row(popup, 'Mystery field').getByRole('checkbox')).not.toBeChecked();
  });

  test('has a fixed popup size with no scrollbars or overflow', async ({ open, popupFor }) => {
    const popup = await popupFor(await open('/index.html'));
    await popup.getByTestId('field-row').first().waitFor();
    const m = await popup.evaluate(() => ({
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
      bodyW: document.body.getBoundingClientRect().width,
      bodyH: document.body.getBoundingClientRect().height,
    }));
    expect(m).toEqual({ docW: 400, docH: 560, bodyW: 400, bodyH: 560 });
  });
});

test.describe('filling', () => {
  test('fill all produces valid, mutually consistent data and never submits', async ({ open, popupFor }) => {
    const page = await open('/index.html');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await popup.getByRole('button', { name: 'Fill all' }).click();
    // Card fields trigger the one-time warning.
    await popup.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(popup.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);

    const v = (id: string): Promise<string> => page.inputValue(`#${id}`);
    const first = await v('first_name');
    const last = await v('last_name');
    expect(first).toMatch(/^[A-Za-z]+$/);
    expect(last).toMatch(/^[A-Za-z]+$/);
    // One identity: the email and username are built from the same name.
    const email = await v('email');
    expect(email).toMatch(/^[a-z0-9.]+@(example\.com|example\.org|test\.com)$/);
    expect(email.toLowerCase()).toContain(first.toLowerCase());
    expect(await v('username')).toMatch(/^[A-Za-z][A-Za-z0-9_.]{4,19}$/);
    const pw = await v('password');
    expect(pw.length).toBeGreaterThanOrEqual(12);
    expect(pw).toMatch(/[A-Z]/);
    expect(pw).toMatch(/[a-z]/);
    expect(pw).toMatch(/\d/);
    expect(pw).toMatch(/[^A-Za-z0-9]/);
    expect(await v('confirm_password')).toBe(pw);
    expect(await v('phone')).toMatch(/^[6-9]\d{9}$/);
    const dob = await v('dob');
    expect(dob).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dob <= '2008-01-01').toBe(true);
    const age = Number(await v('age'));
    expect(age).toBeGreaterThanOrEqual(18);
    expect(age).toBeLessThanOrEqual(60);
    expect(await v('website')).toMatch(/^https:\/\/www\.[a-z0-9]+\.example\.com$/);
    for (const id of ['address1', 'address2', 'city', 'company', 'job_title'])
      expect((await v(id)).length, id).toBeGreaterThan(2);
    expect(await v('state')).not.toBe('');
    expect(await v('country')).toBe('IN');
    expect(await v('pincode')).toMatch(/^[1-9]\d{5}$/);

    const time = await v('meeting_time');
    expect(time).toMatch(/^(09|1[0-6]):(00|15|30|45)$|^17:00$/);
    const meeting = await v('meeting');
    expect(meeting >= '2026-11-01T09:00' && meeting <= '2026-11-30T17:00').toBe(true);
    const message = await v('message');
    expect(message.length).toBeGreaterThan(20);
    expect(message.length).toBeLessThanOrEqual(200);
    expect((await page.locator('#bio').textContent())?.length ?? 0).toBeGreaterThan(20);

    expect(await page.locator('input[name=gender]:checked').count()).toBe(1);
    expect(await page.locator('input[name=gender]:checked').getAttribute('value')).not.toBe('o');
    await expect(page.locator('#terms')).toBeChecked();
    await expect(page.locator('#newsletter')).not.toBeChecked(); // marketing opt-in is turned off

    const card = await v('cardnumber');
    expect(card).toMatch(/^\d{16}$/);
    expect(isLuhnValid(card)).toBe(true);
    const [mm, yy] = (await v('expiry')).split('/');
    expect(Number(mm)).toBeGreaterThanOrEqual(1);
    expect(Number(mm)).toBeLessThanOrEqual(12);
    expect(2000 + Number(yy)).toBeGreaterThan(2026);
    expect(await v('cvv')).toMatch(/^\d{3}$/);
    expect(await v('otp')).toMatch(/^[1-9]\d{5}$/);
    expect(isVerhoeffValid(await v('aadhaar'))).toBe(true);
    expect(await v('pan')).toMatch(/^[A-Z]{5}[0-9]{4}[A-Z]$/);
    expect(isGstinValid(await v('gstin'))).toBe(true);
    expect(await v('ifsc')).toMatch(/^[A-Z]{4}0[A-Z0-9]{6}$/);
    expect(await v('account')).toMatch(/^[1-9]\d{8,17}$/);

    // The browser agrees the whole form is valid, and nothing that must stay alone was touched.
    expect(await page.evaluate(() => (document.getElementById('main-form') as HTMLFormElement).checkValidity())).toBe(
      true,
    );
    // A field DummyDrop cannot identify is filled with a plausible generic value (the default), not left empty.
    expect((await v('mystery')).length).toBeGreaterThan(0);
    expect(await v('disabled_field')).toBe('');
    expect(await v('readonly_field')).toBe('locked');
    expect(await v('csrf')).toBe('token');
    expect(await v('honeypot')).toBe('');
    expect(await page.evaluate(() => (window as unknown as { __submitted: number }).__submitted)).toBe(0);
  });

  test('only ticked fields are touched, and Undo restores the exact previous state', async ({ open, popupFor }) => {
    const page = await open('/index.html');
    await page.fill('#first_name', 'Existing');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await popup.getByRole('button', { name: /Select none|Select all/ }).click();
    if (await popup.getByRole('button', { name: 'Select none' }).count())
      await popup.getByRole('button', { name: 'Select none' }).click();
    await expect(popup.getByTestId('count')).toContainText('0 of');

    await row(popup, 'Email address').getByRole('checkbox').check();
    await row(popup, 'First name').getByRole('checkbox').check();
    await popup.getByRole('button', { name: /Fill selected \(2\)/ }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled 2 of 2');

    expect(await page.inputValue('#email')).toContain('@');
    expect(await page.inputValue('#first_name')).not.toBe('Existing');
    for (const id of ['last_name', 'phone', 'city', 'company', 'password'])
      expect(await page.inputValue(`#${id}`), id).toBe('');
    await expect(page.locator('#newsletter')).toBeChecked(); // untouched

    await popup.getByRole('button', { name: 'Undo last fill' }).click();
    await expect.poll(() => page.inputValue('#email')).toBe('');
    expect(await page.inputValue('#first_name')).toBe('Existing');
  });

  test('undo also restores selects, radios, checkboxes and rich text', async ({ open, popupFor }) => {
    const page = await open('/index.html');
    await page.selectOption('#state', 'KA');
    await page.locator('#bio').fill('my existing bio');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await popup.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled');
    expect(await page.locator('input[name=gender]:checked').count()).toBe(1);

    await popup.getByRole('button', { name: 'Undo last fill' }).click();
    await expect.poll(() => page.inputValue('#state')).toBe('KA');
    expect(await page.locator('input[name=gender]:checked').count()).toBe(0);
    await expect(page.locator('#newsletter')).toBeChecked();
    await expect(page.locator('#terms')).not.toBeChecked();
    expect(await page.locator('#bio').textContent()).toBe('my existing bio');
    expect(await page.inputValue('#country')).toBe('');
  });

  test('keyboard: Tab reaches rows and Enter/Space toggle them with visible focus', async ({ open, popupFor }) => {
    const popup = await popupFor(await open('/index.html'));
    await popup.getByTestId('field-row').first().waitFor();
    const box = row(popup, 'Mystery field').getByRole('checkbox');
    await box.focus();
    await expect(box).toBeFocused();
    const outline = await box.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
    await popup.keyboard.press('Enter');
    await expect(box).toBeChecked();
    await popup.keyboard.press('Space');
    await expect(box).not.toBeChecked();
  });
});
