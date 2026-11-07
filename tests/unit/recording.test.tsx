import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { planFill, type TrackedField, fieldKey } from '../../src/core/fill';
import { DEFAULT_PASSWORD_RULES, generateIdentity, Rng } from '../../src/core/generators';
import { FieldScanner } from '../../src/core/scanner';
import {
  applyImport,
  buildExport,
  normalizeRecorded,
  normalizeSettings,
  parseImport,
  RECORDED_LIMITS,
  serializeExport,
  type Settings,
} from '../../src/core/storage';
import { OptionsApp } from '../../src/options/OptionsApp';
import { PopupApp } from '../../src/popup/App';
import { memoryKV, SettingsStore, SitesStore, LearnedStore } from '../../src/core/storage';
import type { OptionsEnv } from '../../src/options/env';
import { createTestEnv, ONBOARDED, type TestEnv } from './helpers/popupEnv';

let current: TestEnv | null = null;
afterEach(() => {
  current?.destroy();
  current = null;
  document.body.innerHTML = '';
});

const SENSITIVE_FORM = `
  <label for="e">Email</label><input id="e" type="email" name="email">
  <label for="n">First name</label><input id="n" name="first_name">
  <label for="c">City</label><input id="c" name="city">
  <label for="s">Country</label><select id="s" name="country"><option value="">Select</option><option>India</option><option>Canada</option></select>
  <label><input type="radio" name="plan" value="free"> Free</label><label><input type="radio" name="plan" value="pro"> Pro</label>
  <label for="t"><input id="t" type="checkbox" name="terms"> I agree to the terms</label>
  <label for="p">Password</label><input id="p" type="password" name="password">
  <label for="cc">Card number</label><input id="cc" name="cardnumber">
  <label for="cv">CVV</label><input id="cv" name="cvv">
  <label for="o">One-time code</label><input id="o" name="otp">
  <label for="u">Username</label><input id="u" name="username" autocomplete="username">`;

const PROFILE = { id: 'p1', name: 'Test User 1', values: {} };
const withProfile = { ...ONBOARDED, cardWarningAck: true, profiles: [PROFILE], activeProfileId: 'p1' };
const stored = async (t: TestEnv): Promise<Settings> => normalizeSettings(await t.kv.get('dd:settings'));

describe('what recording is allowed to read', () => {
  it('reads ordinary fields, and never passwords, card details, one-time codes or sign-in fields', () => {
    document.body.innerHTML = SENSITIVE_FORM;
    const scanner = new FieldScanner(document, { checkLayout: false });
    const fields = scanner.scan();
    const by = (name: string) => fields.find((f) => f.name === name)!;
    (document.getElementById('e') as HTMLInputElement).value = 'me@example.org';
    (document.getElementById('n') as HTMLInputElement).value = 'Aarav';
    (document.getElementById('p') as HTMLInputElement).value = 'hunter2';
    (document.getElementById('cc') as HTMLInputElement).value = '4111111111111111';
    (document.getElementById('cv') as HTMLInputElement).value = '123';
    (document.getElementById('o') as HTMLInputElement).value = '482913';
    (document.getElementById('u') as HTMLInputElement).value = 'aarav.s';
    (document.getElementById('s') as HTMLSelectElement).value = 'Canada';
    (document.querySelector('[name=plan][value=pro]') as HTMLInputElement).checked = true;
    (document.getElementById('t') as HTMLInputElement).checked = true;

    expect(scanner.readValue(by('email').id)).toBe('me@example.org');
    expect(scanner.readValue(by('first_name').id)).toBe('Aarav');
    expect(scanner.readValue(by('country').id)).toBe('Canada');
    expect(scanner.readValue(by('plan').id)).toBe('Pro');
    expect(scanner.readValue(by('terms').id)).toBeNull(); // checkboxes are never recorded
    for (const name of ['password', 'cardnumber', 'cvv', 'otp']) {
      expect(scanner.isSensitive(by(name).id), name).toBe(true);
      expect(scanner.readValue(by(name).id), name).toBeNull();
    }
    expect(scanner.isSensitive(by('email').id)).toBe(false);
  });

  it('returns nothing for empty fields and unselected dropdowns', () => {
    document.body.innerHTML = SENSITIVE_FORM;
    const scanner = new FieldScanner(document, { checkLayout: false });
    for (const f of scanner.scan()) expect(scanner.readValue(f.id), String(f.name)).toBeNull();
  });
});

describe('recording in the popup', () => {
  function open(settings: Record<string, unknown> = withProfile, panel = false) {
    current = createTestEnv({ html: SENSITIVE_FORM, settings, ...(panel ? { panel: true } : {}) });
    render(<PopupApp env={current.env} variant={panel ? 'panel' : 'popup'} />);
    return current;
  }
  const page = (t: TestEnv) => (id: string) => t.page.getElementById(id) as HTMLInputElement;

  it('needs a profile to record into', async () => {
    open(ONBOARDED);
    await screen.findAllByTestId('field-row');
    expect(screen.queryByRole('button', { name: 'Record' })).not.toBeInTheDocument();
  });

  it('says the popup closes when you click the page, so recording needs it kept open', async () => {
    open();
    await screen.findAllByTestId('field-row');
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));
    expect((await screen.findAllByText(/popup closes when you click the page/)).length).toBeGreaterThan(0);
  });

  it('saves ordinary fields into the active profile, says how many sensitive ones were left out', async () => {
    const t = open(withProfile, true);
    await screen.findAllByTestId('field-row');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Record' }));
    expect((await screen.findAllByText(/Passwords and card details are never saved/)).length).toBeGreaterThan(0);

    const p = page(t);
    p('e').value = 'me@example.org';
    p('n').value = 'Aarav';
    p('c').value = 'Pune';
    p('p').value = 'hunter2';
    p('cc').value = '4111111111111111';
    p('cv').value = '123';
    p('o').value = '482913';
    p('u').value = 'aarav.s';
    p('s').value = 'Canada';

    await user.click(screen.getByRole('button', { name: 'Stop recording' }));
    expect((await screen.findAllByText('Saved 5 values')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/4 sensitive fields were not saved/)).length).toBeGreaterThan(0);

    const recorded = (await stored(t)).profiles[0]!.recorded;
    expect(Object.values(recorded).sort()).toEqual(['Aarav', 'Canada', 'Pune', 'aarav.s', 'me@example.org']);
    const everything = JSON.stringify(await t.kv.get('dd:settings'));
    for (const secret of ['hunter2', '4111111111111111', '482913']) expect(everything).not.toContain(secret);
  });

  it('tells you when there was nothing to record', async () => {
    open(withProfile, true);
    await screen.findAllByTestId('field-row');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Record' }));
    await user.click(screen.getByRole('button', { name: 'Stop recording' }));
    expect((await screen.findAllByText('Nothing was recorded')).length).toBeGreaterThan(0);
  });

  it('fills the recorded values back on a later fill, over generated ones', async () => {
    const t = open(withProfile, true);
    await screen.findAllByTestId('field-row');
    const user = userEvent.setup();
    const p = page(t);
    await user.click(screen.getByRole('button', { name: 'Record' }));
    p('e').value = 'me@example.org';
    p('n').value = 'Aarav';
    p('s').value = 'Canada';
    await user.click(screen.getByRole('button', { name: 'Stop recording' }));
    await screen.findAllByText('Saved 3 values');

    for (const id of ['e', 'n', 's']) p(id).value = '';
    await user.click(screen.getByRole('button', { name: 'Fill all' }));
    await screen.findAllByText(/Filled \d+ of \d+/);
    expect(p('e').value).toBe('me@example.org');
    expect(p('n').value).toBe('Aarav');
    expect(p('s').value).toBe('Canada');
    // Fields with nothing recorded still get generated data.
    expect(p('c').value).not.toBe('');
  });
});

describe('recorded values in settings', () => {
  function setup(settings: Record<string, unknown>) {
    const kv = memoryKV({ 'dd:settings': { onboarded: true, ...settings } });
    const env: OptionsEnv = {
      settings: new SettingsStore(kv),
      sites: new SitesStore(kv),
      learned: new LearnedStore(kv),
      getShortcuts: () => Promise.resolve([]),
      openShortcutsPage: () => undefined,
      siteAccess: {
        list: () => Promise.resolve([]),
        request: () => Promise.resolve(true),
        remove: () => Promise.resolve(true),
      },
      download: () => undefined,
      now: () => Date.UTC(2026, 9, 11),
    } as unknown as OptionsEnv;
    render(<OptionsApp env={env} />);
    return kv;
  }

  it('shows how many are saved with the profile, and clears them', async () => {
    const kv = setup({
      profiles: [
        {
          id: 'p1',
          name: 'Test User 1',
          values: {},
          recorded: { 'text|n:email': 'me@example.org', 'text|n:city': 'Pune' },
        },
      ],
      activeProfileId: 'p1',
    });
    const card = await screen.findByRole('region', { name: 'Profiles' });
    expect(within(card).getByText('2')).toBeInTheDocument();
    expect(within(card).getByText(/Passwords and card details are never recorded/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Clear recorded values' }));
    await waitFor(async () => expect(normalizeSettings(await kv.get('dd:settings')).profiles[0]?.recorded).toEqual({}));
    expect(within(card).queryByRole('button', { name: 'Clear recorded values' })).not.toBeInTheDocument();
  });
});

describe('storage, export and import', () => {
  const rec = { 'text|n:email': 'me@example.org', 'text|n:city': 'Pune' };
  const base = (): Settings =>
    normalizeSettings({
      onboarded: true,
      profiles: [{ id: 'p1', name: 'Test User 1', values: {}, recorded: rec }],
      activeProfileId: 'p1',
    });

  it('cleans damaged recorded values and keeps them bounded', () => {
    expect(normalizeRecorded({ a: 'x', b: 5, c: '', ['k'.repeat(400)]: 'long key', d: 'y'.repeat(2500) })).toEqual({
      a: 'x',
    });
    expect(normalizeRecorded(null)).toEqual({});
    const many = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`k${i}`, 'v']));
    expect(Object.keys(normalizeRecorded(many))).toHaveLength(RECORDED_LIMITS.fields);
  });

  it('round-trips through export and import, and rejects too many', () => {
    const text = serializeExport(buildExport(base(), {}, new Date(0)));
    const ok = parseImport(text, 0);
    expect(ok.ok && ok.data.settings.profiles[0]?.recorded).toEqual(rec);

    const file = JSON.parse(text) as { settings: { profiles: { recorded: Record<string, string> }[] } };
    file.settings.profiles[0]!.recorded = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`k${i}`, 'v']));
    const bad = parseImport(JSON.stringify(file), 0);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join()).toContain('recorded');
  });

  it('keeps recorded values through replace and merge', () => {
    const parsed = parseImport(serializeExport(buildExport(base(), {}, new Date(0))), 0);
    if (!parsed.ok) throw new Error('parse');
    const replaced = applyImport(normalizeSettings({ onboarded: true }), {}, parsed.data, 'replace').settings;
    expect(replaced.profiles[0]?.recorded).toEqual(rec);
    const merged = applyImport(normalizeSettings({ onboarded: true }), {}, parsed.data, 'merge').settings;
    expect(merged.profiles[0]?.recorded).toEqual(rec);
  });
});

describe('priority when filling', () => {
  it('a typed verification code beats a recorded value, which beats saved values', () => {
    document.body.innerHTML = `<label for="a">Code</label><input id="a" name="otp"><label for="b">City</label><input id="b" name="city">`;
    const scanned = new FieldScanner(document, { checkLayout: false }).scan();
    const fields: TrackedField[] = scanned.map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
    const [code, city] = fields as [TrackedField, TrackedField];
    const opts = {
      locale: 'IN' as const,
      emailDomains: ['example.com'],
      password: DEFAULT_PASSWORD_RULES,
      fillUnknown: true,
      now: 0,
    };
    const plan = planFill({
      fields,
      keys: new Set(fields.map((f) => f.key)),
      typeOf: (f) => (f.field.name === 'otp' ? 'otp' : 'city'),
      customFor: () => ['saved value'],
      recordedFor: () => 'recorded value',
      overrides: new Map([[code.key, ['482913']]]),
      explicit: true,
      identity: generateIdentity(new Rng(1), opts),
      opts,
      seed: 1,
      requestId: 'r',
    });
    const items = plan.get(0)!.items;
    expect(items.find((i) => i.id === code.field.id)?.custom).toEqual(['482913']);
    expect(items.find((i) => i.id === city.field.id)?.custom).toEqual(['recorded value']);
  });
});
