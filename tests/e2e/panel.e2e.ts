import AxeBuilder from '@axe-core/playwright';
import { expect, row, test } from './fixtures';

const keepOpenStored = (ext: { worker: { evaluate: <T>(fn: () => Promise<T>) => Promise<T> } }) =>
  ext.worker.evaluate(
    async () => ((await chrome.storage.local.get('dd:settings'))['dd:settings'] as { keepOpen?: boolean }).keepOpen,
  );

test.describe('side panel', () => {
  test('lists fields and fills them, in a docked layout', async ({ open, panelFor }) => {
    const page = await open('/index.html');
    const panel = await panelFor(page);
    await expect(panel.getByTestId('field-row').first()).toBeVisible();
    await panel.getByRole('button', { name: 'Fill all' }).click();
    await panel.getByRole('dialog').getByRole('button', { name: 'Fill anyway' }).click();
    await expect(panel.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);
    expect(await page.inputValue('#email')).toContain('@');
    await panel.getByRole('button', { name: 'Undo last fill' }).click();
    await expect.poll(() => page.inputValue('#email')).toBe('');
  });

  for (const width of [300, 360, 520]) {
    test(`fits a ${width}px wide panel with no horizontal overflow and a scrolling list`, async ({
      open,
      panelFor,
    }) => {
      const panel = await panelFor(await open('/index.html'), { width, height: 640 });
      await expect(panel.getByTestId('field-row').first()).toBeVisible();
      const m = await panel.evaluate(() => {
        const main = document.querySelector('main') as HTMLElement;
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          docH: document.documentElement.scrollHeight,
          winH: window.innerHeight,
          listScrolls: main.scrollHeight > main.clientHeight,
        };
      });
      expect(m.overflowX).toBe(false);
      expect(m.docH).toBeLessThanOrEqual(m.winH); // the panel never grows past the window
      expect(m.listScrolls).toBe(true);
      // The footer actions stay visible at the bottom.
      await expect(panel.getByRole('button', { name: 'Fill all' })).toBeInViewport();
    });
  }

  test('asks for a click on the icon when the tab is not readable yet', async ({ open, panelFor }) => {
    const panel = await panelFor(await open('/index.html'), { noGrant: true });
    await expect(panel.getByText('Click the DummyDrop icon on this page')).toBeVisible();
    await expect(panel.getByRole('button', { name: /Fill/ })).toHaveCount(0);
  });

  test('the pin button shows and changes the keep-open setting', async ({ ext, open, panelFor }) => {
    await ext.worker.evaluate(() => chrome.storage.local.set({ 'dd:settings': { keepOpen: true } }));
    const panel = await panelFor(await open('/index.html'));
    const pin = panel.getByRole('button', { name: 'Unpin from side panel' });
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await pin.click();
    await expect.poll(() => keepOpenStored(ext)).toBe(false);
    await expect(panel.getByRole('button', { name: 'Keep open in side panel' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  test('the settings checkbox switches what the toolbar icon does (popup or side panel)', async ({
    ext,
    optionsPage,
  }) => {
    const popupUrl = () => ext.worker.evaluate(() => chrome.action.getPopup({}));
    await expect.poll(popupUrl).toMatch(/popup\.html$/);
    const opts = await optionsPage();
    const box = opts.getByRole('checkbox', { name: /Keep DummyDrop open in a side panel/ });
    await box.check();
    await expect.poll(popupUrl).toBe(''); // no popup, so the icon click runs the side-panel handler
    await box.uncheck();
    await expect.poll(popupUrl).toMatch(/popup\.html$/);
  });

  test('keep-open is a device setting: restoring a backup does not flip it', async ({ ext, optionsPage }) => {
    const opts = await optionsPage();
    await opts.getByRole('checkbox', { name: /Keep DummyDrop open in a side panel/ }).check();
    await expect.poll(() => ext.worker.evaluate(() => chrome.action.getPopup({}))).toBe('');
    const backup = JSON.stringify({
      app: 'DummyDrop',
      schemaVersion: 1,
      settings: {
        locale: 'GB',
        emailDomains: ['example.com'],
        password: { length: 14, upper: true, lower: true, digits: true, symbols: true },
      },
    });
    await opts
      .getByLabel('Choose a backup file to import')
      .setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
    await opts.getByRole('dialog').getByText('Replace my settings').click();
    await opts.getByRole('dialog').getByRole('button', { name: 'Replace and import' }).click();
    await expect(opts.getByLabel('Country / locale')).toHaveValue('GB');
    await expect(opts.getByRole('checkbox', { name: /Keep DummyDrop open in a side panel/ })).toBeChecked();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`has no WCAG AA violations (${scheme})`, async ({ open, panelFor }) => {
      const panel = await panelFor(await open('/index.html'), { width: 340 });
      await panel.emulateMedia({ colorScheme: scheme });
      await expect(panel.getByTestId('field-row').first()).toBeVisible();
      await expect(row(panel, 'First name').getByRole('checkbox')).toBeChecked();
      await panel.waitForTimeout(400);
      const results = await new AxeBuilder({ page: panel }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual(
        [],
      );
    });
  }
});
