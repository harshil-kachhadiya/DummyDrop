import fs from 'node:fs';
import { expect, row, test } from './fixtures';

/** Record mode on the practice form, in the side panel, with the real extension. */
test.describe('recording', () => {
  test('saves what you type (never passwords or card details) and fills it back later', async ({
    ext,
    open,
    panelFor,
  }) => {
    await ext.worker.evaluate(() =>
      chrome.storage.local.set({
        'dd:settings': {
          onboarded: true,
          lastSeenVersion: '9.9.9',
          cardWarningAck: true,
          profiles: [{ id: 'p1', name: 'Test User 1', values: {} }],
          activeProfileId: 'p1',
        },
      }),
    );
    await ext.context.route('**/practice-live.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: fs.readFileSync('site/practice.html', 'utf8') }),
    );
    const page = await open('/practice-live.html');
    const panel = await panelFor(page);
    await expect(panel.getByTestId('field-row').first()).toBeVisible();

    await panel.getByRole('button', { name: 'Record' }).click();
    await expect(panel.getByTestId('toast')).toContainText('Recording started');

    // The user fills the page by hand, including things that must never be saved.
    await page.fill('#pf-first', 'Aarav');
    await page.fill('#pf-email', 'aarav@example.org');
    await page.fill('#pf-city', 'Pune');
    await page.selectOption('#pf-country', 'India');
    await page.fill('#pf-pass', 'hunter2-secret');
    await page.fill('#pf-card', '4111 1111 1111 1111');
    await page.fill('#pf-cvv', '123');

    await panel.getByRole('button', { name: 'Stop recording' }).click();
    await expect(panel.getByTestId('toast')).toContainText('Saved 4 values');
    await expect(panel.getByTestId('toast')).toContainText('3 sensitive fields were not saved');

    const settings = (await ext.worker.evaluate(
      async () => (await chrome.storage.local.get('dd:settings'))['dd:settings'],
    )) as { profiles: { recorded: Record<string, string>; values: Record<string, string> }[] };
    const text = JSON.stringify(settings);
    for (const secret of ['hunter2-secret', '4111', '"123"']) expect(text).not.toContain(secret);
    expect(Object.values(settings.profiles[0]!.recorded).sort()).toEqual([
      'Aarav',
      'India',
      'Pune',
      'aarav@example.org',
    ]);

    // The same values are in the profile's own boxes too.
    expect(settings.profiles[0]!.values).toMatchObject({
      firstName: 'Aarav',
      email: 'aarav@example.org',
      city: 'Pune',
      country: 'India',
    });

    // Clear the page and fill again: the recorded values come back, the rest are generated.
    for (const id of ['#pf-first', '#pf-email', '#pf-city']) await page.fill(id, '');
    await page.selectOption('#pf-country', '');
    await panel.getByRole('button', { name: 'Fill all' }).click();
    await expect(panel.getByTestId('toast')).toContainText(/Filled \d+ of \d+/);
    expect(await page.inputValue('#pf-first')).toBe('Aarav');
    expect(await page.inputValue('#pf-email')).toBe('aarav@example.org');
    expect(await page.inputValue('#pf-city')).toBe('Pune');
    expect(await page.inputValue('#pf-country')).toBe('India');
    expect(await page.inputValue('#pf-last')).not.toBe('');
    await expect(row(panel, 'Mobile number')).toContainText('Filled');
  });
});
