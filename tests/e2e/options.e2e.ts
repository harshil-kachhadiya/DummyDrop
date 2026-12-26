import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, row, test } from './fixtures';

test.describe('options page', () => {
  test('settings apply to the popup immediately (country)', async ({ open, optionsPage, popupFor }) => {
    const opts = await optionsPage();
    const page = await open('/shadow.html'); // a mobile field with no pattern of its own
    const popup = await popupFor(page);
    await expect(popup.getByTestId('field-row')).toHaveCount(3);

    // Switch to the US while the popup is already open: it syncs live.
    await opts.getByLabel('Country / locale').selectOption('US');
    await expect(opts.getByText('All changes saved')).toBeVisible();
    await popup.getByRole('button', { name: 'Fill all' }).click();
    await expect(popup.getByTestId('toast')).toContainText('Filled 3 of 3');
    // US numbers: 10 digits, area code and exchange not starting with 0 or 1.
    expect(await page.locator('signup-card phone-field input').inputValue()).toMatch(/^[2-9]\d{2}[2-9]\d{6}$/);
    // A US name comes from the US list, not the Indian one.
    expect(await page.locator('signup-card input[name=first_name]').inputValue()).toMatch(/^[A-Z][a-z]+$/);
  });

  test('my values: rejects a bad phone with guidance, then fills with the saved one', async ({
    open,
    optionsPage,
    popupFor,
  }) => {
    const opts = await optionsPage();
    await opts.getByRole('button', { name: /^Phone/ }).click();
    await opts.getByText('My values', { exact: true }).click(); // the radio is visually hidden: click its label
    const input = opts.getByLabel('Add a phone value');
    await input.fill('987654321');
    await input.press('Enter');
    await expect(opts.getByRole('alert').filter({ hasText: 'You entered 9 digits' })).toBeVisible();
    await input.fill('9123456780');
    await input.press('Enter');
    await expect(opts.getByRole('list', { name: 'Saved phone values' })).toContainText('9123456780');

    const page = await open('/index.html');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await row(popup, 'Mobile number').getByRole('checkbox').check();
    await popup.getByRole('button', { name: /Fill selected/ }).click();
    await popup.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(popup.getByTestId('toast')).toBeVisible();
    expect(await page.inputValue('#phone')).toBe('9123456780');
  });

  test('profiles: create one, make it active, and fill the whole identity in one click', async ({
    open,
    optionsPage,
    popupFor,
  }) => {
    const opts = await optionsPage();
    await opts.getByRole('button', { name: 'New profile' }).click();
    await opts.getByRole('button', { name: 'Rename' }).click();
    await opts.getByLabel('Profile name').fill('Client Demo');
    await opts.getByLabel('Profile name').press('Enter');
    await opts.getByLabel('Email', { exact: true }).fill('client.demo@example.com');
    await opts.getByLabel('Email', { exact: true }).press('Enter');
    await opts.getByLabel('Phone', { exact: true }).fill('9876501234');
    await opts.getByLabel('Phone', { exact: true }).press('Enter');
    await expect(opts.getByText('Active', { exact: true }).first()).toBeVisible();

    const page = await open('/index.html');
    const popup = await popupFor(page);
    await popup.getByTestId('field-row').first().waitFor();
    await popup.getByRole('button', { name: 'Fill profile' }).click();
    await popup.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(popup.getByTestId('toast')).toBeVisible();
    expect(await page.inputValue('#email')).toBe('client.demo@example.com');
    expect(await page.inputValue('#phone')).toBe('9876501234');
    expect((await page.inputValue('#first_name')).length).toBeGreaterThan(1); // fields not in the profile get dummy data
  });

  test('export then import round-trips, with confirmation and clear errors', async ({ optionsPage }) => {
    const opts = await optionsPage();
    await opts.getByLabel('Country / locale').selectOption('GB');
    await opts.getByRole('button', { name: 'New profile' }).click();
    await expect(opts.getByText('All changes saved')).toBeVisible();

    const [download] = await Promise.all([
      opts.waitForEvent('download'),
      opts.getByRole('button', { name: 'Export backup' }).click(),
    ]);
    const file = path.join(os.tmpdir(), `dd-${Date.now()}.json`);
    await download.saveAs(file);
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      app: string;
      settings: { locale: string; profiles: unknown[] };
    };
    expect(download.suggestedFilename()).toMatch(/^fillwink-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(data.app).toBe('FillWink');
    expect(data.settings.locale).toBe('GB');
    expect(data.settings.profiles).toHaveLength(1);

    // A broken file explains itself and changes nothing.
    const bad = path.join(os.tmpdir(), `dd-bad-${Date.now()}.json`);
    fs.writeFileSync(bad, JSON.stringify({ ...data, settings: { ...data.settings, locale: 'XX' } }));
    await opts.getByLabel('Choose a backup file to import').setInputFiles(bad);
    await expect(opts.getByTestId('import-error')).toContainText('settings.locale');
    await expect(opts.getByTestId('import-error')).toContainText('Nothing was changed');

    // A good file asks first; Replace restores the exported state after a reset.
    await opts.getByRole('button', { name: /Reset all settings/ }).click();
    await opts.getByRole('dialog').getByRole('button', { name: 'Reset everything' }).click();
    await expect(opts.getByText(/reset to the defaults/)).toBeVisible();
    await expect(opts.getByLabel('Country / locale')).toHaveValue('IN');
    await opts.getByLabel('Choose a backup file to import').setInputFiles(file);
    const dialog = opts.getByRole('dialog');
    await expect(dialog).toContainText('contains 1 profile');
    await expect(opts.getByLabel('Country / locale')).toHaveValue('IN'); // not applied yet
    await dialog.getByText('Replace my settings').click();
    await dialog.getByRole('button', { name: 'Replace and import' }).click();
    await expect(opts.getByLabel('Country / locale')).toHaveValue('GB');
  });

  test('lists the keyboard shortcuts', async ({ optionsPage }) => {
    const opts = await optionsPage();
    const card = opts.getByRole('region', { name: 'Keyboard shortcuts' });
    await expect(card.getByText('Open FillWink')).toBeVisible();
    await expect(card.getByText('Fill all fields with the active profile')).toBeVisible();
    await expect(card.getByText('Fill only the field the cursor is in')).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`has no WCAG AA violations (${scheme})`, async ({ optionsPage }) => {
      const opts = await optionsPage();
      await opts.emulateMedia({ colorScheme: scheme });
      await opts.getByRole('button', { name: /^Phone/ }).click(); // expand one data row too
      const results = await new AxeBuilder({ page: opts }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual(
        [],
      );
    });
  }
});

test('deep links such as #access scroll to their section once the page has loaded', async ({ ext, optionsPage }) => {
  const opts = await optionsPage();
  await opts.setViewportSize({ width: 1100, height: 700 });
  await opts.goto(`chrome-extension://${ext.id}/options.html#access`);
  await expect(opts.getByRole('heading', { name: 'Always-on sites' })).toBeInViewport({ timeout: 5000 });
  await expect(opts.getByRole('heading', { name: 'General' })).not.toBeInViewport();
});
