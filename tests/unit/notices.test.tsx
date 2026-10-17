import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { pendingNotice, REVIEW_AFTER_FILLS, SITE_URL, STORE_REVIEWS_URL, WHATS_NEW_URL } from '../../src/core/app';
import {
  memoryKV,
  normalizeSettings,
  buildExport,
  applyImport,
  parseImport,
  serializeExport,
} from '../../src/core/storage';
import { PopupApp } from '../../src/popup/App';
import { createTestEnv, TEST_VERSION, type TestEnv } from './helpers/popupEnv';

let current: TestEnv | null = null;
afterEach(() => {
  current?.destroy();
  current = null;
});

const FORM = `<label for="e">Email</label><input id="e" type="email" name="email">
              <label for="n">First name</label><input id="n" name="first_name">`;
const settings = (over: Record<string, unknown> = {}) => normalizeSettings({ onboarded: true, ...over });

describe('which notice is due', () => {
  it('shows what is new once per version, for people who finished the welcome screens', () => {
    expect(pendingNotice(settings({ lastSeenVersion: '' }), '1.4.0', '')).toBe('whatsNew');
    expect(pendingNotice(settings({ lastSeenVersion: '1.3.0' }), '1.4.0', '')).toBe('whatsNew');
    expect(pendingNotice(settings({ lastSeenVersion: '1.4.0' }), '1.4.0', '')).toBeNull();
    expect(pendingNotice(normalizeSettings({ lastSeenVersion: '' }), '1.4.0', '')).toBeNull(); // not onboarded
  });

  it('asks for a review once, after enough fills, and only when the store page is known', () => {
    const seen = { lastSeenVersion: '1.4.0' };
    const url = 'https://chromewebstore.google.com/detail/x/reviews';
    expect(pendingNotice(settings({ ...seen, fillCount: REVIEW_AFTER_FILLS - 1 }), '1.4.0', url)).toBeNull();
    expect(pendingNotice(settings({ ...seen, fillCount: REVIEW_AFTER_FILLS }), '1.4.0', url)).toBe('review');
    expect(pendingNotice(settings({ ...seen, fillCount: 99, reviewState: 'done' }), '1.4.0', url)).toBeNull();
    expect(pendingNotice(settings({ ...seen, fillCount: 99 }), '1.4.0', '')).toBeNull();
  });

  it('shows what is new before the review prompt', () => {
    const s = settings({ lastSeenVersion: '1.3.0', fillCount: 50 });
    expect(pendingNotice(s, '1.4.0', 'https://x.test/')).toBe('whatsNew');
  });

  it('keeps the review prompt off until the store address is set, and the site address matches the website', () => {
    expect(STORE_REVIEWS_URL === '' || /^https:\/\/chromewebstore\.google\.com\//.test(STORE_REVIEWS_URL)).toBe(true);
    const config = JSON.parse(fs.readFileSync('site-src/config.json', 'utf8')) as { siteUrl: string };
    expect(SITE_URL).toBe(config.siteUrl);
    expect(WHATS_NEW_URL).toBe(`${config.siteUrl}whats-new.html`);
  });
});

describe('device-level counters', () => {
  it('are cleaned in storage, kept out of exports, and never overwritten by an import', () => {
    const s = normalizeSettings({
      onboarded: true,
      lastSeenVersion: 'v1<script>',
      fillCount: -5,
      reviewState: 'maybe',
    });
    expect(s).toMatchObject({ lastSeenVersion: '', fillCount: 0, reviewState: 'idle' });
    expect(normalizeSettings({ fillCount: 5e9 }).fillCount).toBe(1_000_000);
    expect(normalizeSettings({ fillCount: 7.6 }).fillCount).toBe(8);

    const mine = settings({ lastSeenVersion: '1.4.0', fillCount: 42, reviewState: 'done' });
    const file = buildExport(mine, {}, new Date(0));
    for (const k of ['lastSeenVersion', 'fillCount', 'reviewState']) expect(file.settings).not.toHaveProperty(k);
    const parsed = parseImport(serializeExport(file), 0);
    if (!parsed.ok) throw new Error('parse');
    const out = applyImport(mine, {}, parsed.data, 'replace').settings;
    expect(out).toMatchObject({ lastSeenVersion: '1.4.0', fillCount: 42, reviewState: 'done' });
  });
});

describe('in the popup', () => {
  function open(settingsInit: Record<string, unknown>, reviewUrl = '') {
    current = createTestEnv({ html: FORM, settings: { onboarded: true, ...settingsInit }, reviewUrl });
    render(<PopupApp env={current.env} />);
    return current;
  }
  const stored = async (t: TestEnv) => normalizeSettings(await t.kv.get('dd:settings'));

  it('shows no notice for someone who has seen this version', async () => {
    open({ lastSeenVersion: TEST_VERSION });
    await screen.findAllByTestId('field-row');
    expect(screen.queryByTestId('notice')).not.toBeInTheDocument();
  });

  it('tells an updated user, opens the release notes and does not show again', async () => {
    const t = open({ lastSeenVersion: '1.0.0' });
    const notice = await screen.findByTestId('notice');
    expect(notice).toHaveTextContent(`DummyDrop was updated to ${TEST_VERSION}.`);
    await userEvent.click(within(notice).getByRole('button', { name: "See what's new" }));
    expect(t.openUrl).toHaveBeenCalledWith(WHATS_NEW_URL);
    await waitFor(() => expect(screen.queryByTestId('notice')).not.toBeInTheDocument());
    expect((await stored(t)).lastSeenVersion).toBe(TEST_VERSION);
  });

  it('can be dismissed without opening anything', async () => {
    const t = open({ lastSeenVersion: '' });
    await userEvent.click(within(await screen.findByTestId('notice')).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByTestId('notice')).not.toBeInTheDocument());
    expect(t.openUrl).not.toHaveBeenCalled();
    expect((await stored(t)).lastSeenVersion).toBe(TEST_VERSION);
  });

  it('gives a brand-new user the welcome screens, and no notice afterwards', async () => {
    current = createTestEnv({ html: FORM });
    render(<PopupApp env={current.env} />);
    const user = userEvent.setup();
    await screen.findByText('Find every field');
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findAllByTestId('field-row');
    expect(screen.queryByTestId('notice')).not.toBeInTheDocument();
    expect((await stored(current)).lastSeenVersion).toBe(TEST_VERSION);
  });

  it('counts only fills that put something in a field', async () => {
    const t = open({ lastSeenVersion: TEST_VERSION });
    await screen.findAllByTestId('field-row');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Fill selected/ }));
    await screen.findByTestId('toast');
    await waitFor(async () => expect((await stored(t)).fillCount).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Fill again with a new identity' }));
    await waitFor(async () => expect((await stored(t)).fillCount).toBe(2));
  });

  it('asks for a review once after enough fills, and only with a store address', async () => {
    const url = 'https://chromewebstore.google.com/detail/dummydrop/abc/reviews';
    const t = open({ lastSeenVersion: TEST_VERSION, fillCount: REVIEW_AFTER_FILLS }, url);
    const notice = await screen.findByTestId('notice');
    expect(notice).toHaveTextContent('Enjoying DummyDrop?');
    await userEvent.click(within(notice).getByRole('button', { name: 'Leave a review' }));
    expect(t.openUrl).toHaveBeenCalledWith(url);
    await waitFor(async () => expect((await stored(t)).reviewState).toBe('done'));
    await waitFor(() => expect(screen.queryByTestId('notice')).not.toBeInTheDocument());
  });

  it('"Not now" also ends the prompt for good, and without a store address nothing is asked', async () => {
    const t = open({ lastSeenVersion: TEST_VERSION, fillCount: 30 }, 'https://chromewebstore.google.com/x');
    await userEvent.click(within(await screen.findByTestId('notice')).getByRole('button', { name: 'Not now' }));
    expect(t.openUrl).not.toHaveBeenCalled();
    await waitFor(async () => expect((await stored(t)).reviewState).toBe('done'));
    t.destroy();

    const kv = memoryKV({ 'dd:settings': { onboarded: true, lastSeenVersion: TEST_VERSION, fillCount: 99 } });
    current = createTestEnv({ html: FORM, kv });
    render(<PopupApp env={current.env} />);
    await screen.findAllByTestId('field-row');
    expect(screen.queryByTestId('notice')).not.toBeInTheDocument();
  });
});
