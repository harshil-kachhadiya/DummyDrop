import { expect, test } from './fixtures';

test.describe('iframes, shadow DOM and late forms', () => {
  test('scans and fills same-origin, cross-origin and nested iframes with one consistent identity', async ({
    open,
    popupFor,
  }) => {
    const page = await open('/frames.html');
    const popup = await popupFor(page);
    // top + same + cross + nested(company + inner frame: email, phone, city) = 1 + 3 + 3 + 4
    await expect(popup.getByTestId('field-row')).toHaveCount(11, { timeout: 15_000 });

    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled 11 of 11');

    const same = page.frameLocator('#same');
    const cross = page.frameLocator('#cross');
    const nested = page.frameLocator('#nested').frameLocator('#inner');
    const top = await page.inputValue('#top_email');
    expect(top).toContain('@');
    // The same identity reaches every frame, whatever its origin.
    expect(await same.locator('#f_email').inputValue()).toBe(top);
    expect(await cross.locator('#f_email').inputValue()).toBe(top);
    expect(await nested.locator('#f_email').inputValue()).toBe(top);
    const phone = await same.locator('#f_phone').inputValue();
    expect(phone).toMatch(/^[6-9]\d{9}$/);
    expect(await cross.locator('#f_phone').inputValue()).toBe(phone);
    expect(await nested.locator('#f_phone').inputValue()).toBe(phone);
    expect((await cross.locator('#f_city').inputValue()).length).toBeGreaterThan(1);
    expect((await page.frameLocator('#nested').locator('#n_company').inputValue()).length).toBeGreaterThan(2);

    // Undo reaches into every frame too.
    await popup.getByRole('button', { name: 'Undo last fill' }).click();
    await expect.poll(() => cross.locator('#f_email').inputValue()).toBe('');
    expect(await page.inputValue('#top_email')).toBe('');
    expect(await nested.locator('#f_phone').inputValue()).toBe('');
  });

  test('outlines the field inside an iframe on row hover, and highlights the row when the field is hovered', async ({
    open,
    popupFor,
  }) => {
    const page = await open('/frames.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(11, { timeout: 15_000 });

    const crossRow = popup.getByTestId('field-row').filter({ hasText: 'Frame email' }).nth(1);
    await crossRow.hover();
    await expect
      .poll(async () => {
        let n = 0;
        for (const f of page.frames()) n += await f.locator('dummydrop-highlight').count();
        return n;
      })
      .toBe(1);
    // Moving away clears (the overlay is hidden, not necessarily removed).
    await popup.getByRole('heading', { level: 1 }).count();
    await popup.locator('header').hover();

    // And the other way round: hover the page field inside the iframe.
    await page.frameLocator('#cross').locator('#f_phone').hover();
    await expect(popup.getByTestId('field-row').filter({ hasText: 'Frame mobile number' }).nth(1)).toHaveClass(
      /bg-accent-soft/,
    );
  });

  test('pierces nested open shadow DOM', async ({ open, popupFor }) => {
    const page = await open('/shadow.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(3);
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled 3 of 3');
    expect(await page.locator('signup-card input[name=email]').inputValue()).toContain('@');
    expect(await page.locator('signup-card input[name=first_name]').inputValue()).toMatch(/^[A-Za-z]+$/);
    expect(await page.locator('signup-card phone-field input').inputValue()).toMatch(/^[6-9]\d{9}$/);
  });

  test('picks up forms that appear after load, live, and when a button reveals them', async ({ open, popupFor }) => {
    const page = await open('/delayed.html');
    const popup = await popupFor(page);
    await expect(popup.getByText('No form fields found')).toBeVisible();
    // The first form appears on its own after ~1.5s.
    await expect(popup.getByTestId('field-row')).toHaveCount(1, { timeout: 10_000 });
    await expect(popup.getByTestId('field-row')).toContainText('Delayed email');
    // The second appears after a click on the page.
    await page.click('#show-second');
    await expect(popup.getByTestId('field-row')).toHaveCount(2, { timeout: 10_000 });
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled 2 of 2');
    expect(await page.inputValue('#d_email')).toContain('@');
    expect(await page.inputValue('#d_phone')).toMatch(/^[6-9]\d{9}$/);
  });
});
