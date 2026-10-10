import { expect, test } from './fixtures';

interface AppState {
  values: Record<string, unknown>;
  touched?: Record<string, boolean>;
}

const readState = async (page: import('@playwright/test').Page): Promise<AppState> =>
  JSON.parse((await page.locator('#state').textContent()) ?? '{}') as AppState;

test.describe('frameworks actually register the values', () => {
  test('React controlled inputs: state, DOM and blur handlers all agree', async ({ open, popupFor }) => {
    const page = await open('/react.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(7);
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);

    const state = await readState(page);
    expect(String(state.values.name)).toMatch(/^[A-Za-z]+ [A-Za-z]+$/);
    expect(String(state.values.email)).toContain('@');
    expect(String(state.values.phone)).toMatch(/^[6-9]\d{9}$/);
    expect(state.values.country).toBe('IN');
    expect(String(state.values.note).length).toBeGreaterThan(20);
    expect(state.values.terms).toBe(true);
    expect(['free', 'pro']).toContain(state.values.plan);
    // Formik-style "touched" tracking depends on the blur events.
    expect(state.touched).toMatchObject({ name: true, email: true, phone: true, country: true, note: true });

    // The DOM still shows exactly what React holds, and it stays that way (no revert on re-render).
    await page.waitForTimeout(400);
    expect(await page.inputValue('#email')).toBe(state.values.email);
    expect(await page.inputValue('#name')).toBe(state.values.name);
    expect(await page.inputValue('#country')).toBe('IN');
    await expect(page.locator('#terms')).toBeChecked();
    expect(await readState(page)).toEqual(state);
    expect(await page.evaluate(() => (window as unknown as { __submitted?: number }).__submitted ?? 0)).toBe(0);

    // Undo goes through React too.
    await popup.getByRole('button', { name: 'Undo last fill' }).click();
    await expect.poll(async () => (await readState(page)).values.email).toBe('');
    expect((await readState(page)).values.terms).toBe(false);
  });

  test('Vue v-model: trims, converts numbers and updates the model', async ({ open, popupFor }) => {
    const page = await open('/vue.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(8);
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);

    const form = (await readState(page)) as unknown as Record<string, unknown>;
    const f = form as Record<string, unknown>;
    expect(String(f.name)).toMatch(/^[A-Za-z]+ [A-Za-z]+$/);
    expect(String(f.email)).toContain('@');
    expect(String(f.phone)).toMatch(/^[6-9]\d{9}$/);
    expect(typeof f.age).toBe('number'); // v-model.number converted it
    expect(f.age as number).toBeGreaterThanOrEqual(18);
    expect(f.country).toBe('IN');
    expect(f.terms).toBe(true);
    expect(['free', 'pro']).toContain(f.plan);
    expect(String(f.message).length).toBeGreaterThan(20);
  });

  test('framework-style rich text editor receives input events', async ({ open, popupFor }) => {
    const page = await open('/rich.html');
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(1);
    await popup.getByRole('button', { name: 'Fill selected (1)' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled 1 of 1');
    const model = JSON.parse((await page.locator('#model').textContent()) ?? '{}') as {
      text: string;
      inputEvents: number;
      beforeInputEvents: number;
    };
    expect(model.text.length).toBeGreaterThan(20);
    expect(model.text).toBe(await page.locator('#editor').textContent());
    expect(model.inputEvents).toBeGreaterThanOrEqual(1);
    expect(model.beforeInputEvents).toBeGreaterThanOrEqual(1);
  });
});
