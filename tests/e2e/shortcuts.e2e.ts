import { expect, test, type Extension } from './fixtures';

/** What the browser does when a shortcut is pressed on the active tab (automation can't press browser-level keys). */
const press = (ext: Extension, command: string): Promise<void> =>
  ext.worker.evaluate(async (name) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    (chrome.commands.onCommand as unknown as { dispatch(c: string, t: unknown): void }).dispatch(name, tab);
  }, command);

test.describe('keyboard shortcuts', () => {
  test('the browser assigns Alt+A and Alt+Z', async ({ ext }) => {
    const keys = await ext.worker.evaluate(async () =>
      Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name, c.shortcut])),
    );
    expect(keys['fill-all-active-profile']).toMatch(/^(Alt\+A|⌥A)$/);
    expect(keys['fill-focused-field']).toMatch(/^(Alt\+Z|⌥Z)$/);
  });

  test('fill-one-field fills only the field with the cursor, and keeps it there', async ({ ext, open }) => {
    const page = await open('/index.html');
    await page.bringToFront();
    await page.focus('#email');
    await press(ext, 'fill-focused-field');
    await expect(page.locator('#email')).toHaveValue(/@/);
    await expect(page.locator('#email')).toBeFocused();
    await expect(page.locator('#first_name')).toHaveValue('');
  });

  test('fill-all fills the whole form', async ({ ext, open }) => {
    const page = await open('/index.html');
    await page.bringToFront();
    await press(ext, 'fill-all-active-profile');
    await expect(page.locator('#email')).toHaveValue(/@/);
    await expect(page.locator('#first_name')).not.toHaveValue('');
  });

  test('fill-one-field works inside an iframe', async ({ ext, open }) => {
    const page = await open('/frames.html');
    await page.bringToFront();
    const inputs = page.frameLocator('iframe').first().locator('input:visible');
    await inputs.first().focus();
    await press(ext, 'fill-focused-field');
    await expect(inputs.first()).not.toHaveValue('');
    await expect(inputs.nth(1)).toHaveValue('');
  });

  test('the next empty field shortcut still works', async ({ ext, open }) => {
    const page = await open('/index.html');
    await page.bringToFront();
    await press(ext, 'fill-next-field');
    await expect(page.locator('#first_name')).not.toHaveValue('');
    await expect(page.locator('#email')).toHaveValue('');
  });
});
