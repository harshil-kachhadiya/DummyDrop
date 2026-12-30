import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { planFill, type TrackedField, fieldKey } from '../../src/core/fill';
import { PROFILE_TYPES, profileValuesFromRecording, recordedKeyLabel } from '../../src/core/app';
import { DEFAULT_PASSWORD_RULES, generateIdentity, Rng } from '../../src/core/generators';
import { FieldScanner } from '../../src/core/scanner';
import {
  applyImport,
  buildExport,
  mergeRecorded,
  normalizeRecorded,
  normalizeSettings,
  parseImport,
  RECORDED_LIMITS,
  recordedForSite,
  recordedKey,
  splitRecordedKey,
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

const HOST = 'shop.example.com';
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
    // The same values also fill the profile's own boxes, where the field was recognised.
    expect((await stored(t)).profiles[0]!.values).toMatchObject({
      email: 'me@example.org',
      firstName: 'Aarav',
      city: 'Pune',
      country: 'Canada',
      username: 'aarav.s',
    });
    expect((await screen.findAllByText(/and 5 to its fields/)).length).toBeGreaterThan(0);
    const everything = JSON.stringify(await t.kv.get('dd:settings'));
    for (const secret of ['hunter2', '4111111111111111', '482913']) expect(everything).not.toContain(secret);
  });

  it.each(['cardNumber', 'cvv', 'password', 'otp', 'pin'] as const)(
    'never saves a field you have marked as %s yourself, and counts it as left out',
    async (type) => {
      const t = open(withProfile, true);
      await screen.findAllByTestId('field-row');
      await t.env.sites.setChoice(HOST, 'text|n:city', type);
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Record' }));
      page(t)('c').value = '4111111111111111';
      page(t)('n').value = 'Aarav';
      await user.click(screen.getByRole('button', { name: 'Stop recording' }));
      expect((await screen.findAllByText('Saved 1 value')).length).toBeGreaterThan(0);
      expect((await screen.findAllByText(/1 sensitive field was not saved/)).length).toBeGreaterThan(0);
      expect(JSON.stringify(await t.kv.get('dd:settings'))).not.toContain('4111111111111111');
    },
  );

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

  const recordedOn = (host: string): Record<string, unknown> => ({
    ...withProfile,
    profiles: [{ ...PROFILE, recorded: { [recordedKey(host, 'text|n:city')]: 'Recorded City' } }],
  });
  const fillAll = async (t: TestEnv, source?: string): Promise<string> => {
    await screen.findAllByTestId('field-row');
    if (source) await userEvent.selectOptions(screen.getByLabelText('Data source for this fill'), source);
    await userEvent.click(screen.getByRole('button', { name: 'Fill all' }));
    await screen.findAllByText(/Filled \d+ of \d+/);
    return page(t)('c').value;
  };

  it('fills a recorded value only on the site it was recorded on', async () => {
    const elsewhere = open(recordedOn('other-site.example'), true);
    expect(await fillAll(elsewhere)).not.toBe('Recorded City');
    cleanup();
    elsewhere.destroy();
    const here = open(recordedOn(HOST), true);
    expect(await fillAll(here)).toBe('Recorded City');
  });

  it('uses none of them when you ask for dummy data', async () => {
    expect(await fillAll(open(recordedOn(HOST), true), 'Dummy data')).not.toBe('Recorded City');
  });

  it('records into the profile that was active at the start, which cannot be changed meanwhile', async () => {
    open(withProfile, true);
    await screen.findAllByTestId('field-row');
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));
    expect(screen.getByLabelText('Active profile')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
    expect(screen.getByLabelText('Active profile')).toBeEnabled();
  });

  it('counts only the values that were really kept', async () => {
    const t = open(withProfile, true);
    await screen.findAllByTestId('field-row');
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));
    page(t)('n').value = 'Aarav';
    page(t)('c').value = 'x'.repeat(RECORDED_LIMITS.valueLength + 1);
    await userEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
    expect((await screen.findAllByText('Saved 1 value')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 value was too long or too many to keep/).length).toBeGreaterThan(0);
  });

  it('says so when the browser could not save', async () => {
    const t = open(withProfile, true);
    await screen.findAllByTestId('field-row');
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));
    page(t)('n').value = 'Aarav';
    t.kv.set = () => Promise.reject(new Error('QUOTA_BYTES quota exceeded'));
    await userEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
    expect((await screen.findAllByText("Couldn't save what you typed")).length).toBeGreaterThan(0);
  });
});

describe('where a recorded value belongs', () => {
  it('is its site and field; older ones without a site are kept but never filled', () => {
    const key = recordedKey('www.Example.com', 'text|n:a|b');
    expect(splitRecordedKey(key)).toEqual({ host: 'example.com', fingerprint: 'text|n:a|b' });
    expect(splitRecordedKey('text|n:email')).toEqual({ host: null, fingerprint: 'text|n:email' });
    const all = { [key]: '1', 'text|n:email': '2', [recordedKey('', 'text|l:city')]: '3' };
    expect(recordedForSite(all, 'example.com')).toEqual({ 'text|n:a|b': '1' });
    expect(recordedForSite(all, '')).toEqual({ 'text|l:city': '3' });
    expect(recordedForSite(all, null)).toEqual({});
    expect(recordedKeyLabel(recordedKey('example.com', 'text|n:first_name'))).toBe('first name');
  });

  it('keeps the newest when there are too many', () => {
    const old = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`text|n:f${i}`, 'v']));
    const next = mergeRecorded(old, 'example.com', { 'text|n:new': 'fresh' });
    expect(Object.keys(next)).toHaveLength(RECORDED_LIMITS.fields);
    expect(next[recordedKey('example.com', 'text|n:new')]).toBe('fresh');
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
    expect(within(card).getAllByText('2').length).toBeGreaterThan(0);
    expect(within(card).getByText(/Passwords and card details are never recorded/)).toBeInTheDocument();
    // The recorded key and value pairs can be read, and removed one at a time.
    await userEvent.click(within(card).getByText('Show the recorded key and value pairs'));
    const list = within(card).getByRole('list', { name: 'Recorded values' });
    expect(within(list).getByText('email')).toBeInTheDocument();
    expect(within(list).getByText('me@example.org')).toBeInTheDocument();
    expect(within(list).getByText('Pune')).toBeInTheDocument();
    await userEvent.click(within(list).getByRole('button', { name: 'Remove recorded city' }));
    await waitFor(async () =>
      expect(normalizeSettings(await kv.get('dd:settings')).profiles[0]?.recorded).toEqual({
        'text|n:email': 'me@example.org',
      }),
    );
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
    expect(normalizeRecorded({ a: 'x', b: 5, c: '', ['k'.repeat(700)]: 'long key', d: 'y'.repeat(2500) })).toEqual({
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

describe('recorded values become the profile own fields', () => {
  const track = (html: string): TrackedField[] => {
    document.body.innerHTML = html;
    return new FieldScanner(document, { checkLayout: false })
      .scan()
      .map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
  };
  const ctx = { locale: 'IN' as const, password: DEFAULT_PASSWORD_RULES, now: Date.UTC(2026, 9, 11) };
  const FORM = `
    <label for="e">Email</label><input id="e" type="email" name="email">
    <label for="m">Mobile number</label><input id="m" type="tel" name="mobile">
    <label for="f">First name</label><input id="f" name="first_name">
    <label for="x">Mystery</label><input id="x" name="zzz_unknown_77">`;

  it('maps recorded values to the profile type of each recognised field', () => {
    const fields = track(FORM);
    const fp = (name: string) => fields.find((f) => f.field.name === name)!.field.fingerprint;
    const out = profileValuesFromRecording(
      fields,
      undefined,
      {
        [fp('email')]: ' me@example.org ',
        [fp('mobile')]: '9876543210',
        [fp('first_name')]: 'Aarav',
        [fp('zzz_unknown_77')]: 'hello',
      },
      ctx,
    );
    expect(out).toEqual({ email: 'me@example.org', phone: '9876543210', firstName: 'Aarav' });
  });

  it('leaves out a value that is not valid for its type, and fields with no recorded value', () => {
    const fields = track(FORM);
    const fp = (name: string) => fields.find((f) => f.field.name === name)!.field.fingerprint;
    const out = profileValuesFromRecording(
      fields,
      undefined,
      { [fp('mobile')]: '12345', [fp('email')]: 'not an email' },
      ctx,
    );
    expect(out).toEqual({});
    expect(profileValuesFromRecording(fields, undefined, {}, ctx)).toEqual({});
  });

  it('uses the type you set for an unclear field, and ignores your own custom fields', () => {
    const fields = track(FORM);
    const mystery = fields.find((f) => f.field.name === 'zzz_unknown_77')!;
    expect(
      profileValuesFromRecording(
        fields,
        { [mystery.field.fingerprint]: 'city' },
        { [mystery.field.fingerprint]: 'Pune' },
        ctx,
      ),
    ).toEqual({ city: 'Pune' });
    expect(
      profileValuesFromRecording(
        fields,
        { [mystery.field.fingerprint]: 'custom:e1' },
        { [mystery.field.fingerprint]: 'E-1' },
        ctx,
      ),
    ).toEqual({});
  });

  it('only ever offers the types a profile has a box for', () => {
    for (const t of ['unknown', 'longText', 'currentDate', 'currentTime', 'randomTime'])
      expect(PROFILE_TYPES).not.toContain(t);
    expect(PROFILE_TYPES).toContain('email');
  });

  it('names a recorded key the way the page does', () => {
    expect(recordedKeyLabel('text|n:first_name')).toBe('first name');
    expect(recordedKeyLabel('email|n:work-email')).toBe('work email');
    expect(recordedKeyLabel('text|l:work email')).toBe('work email');
    expect(recordedKeyLabel('text|p:e.g. jane')).toBe('e g jane');
    expect(recordedKeyLabel('weird')).toBe('weird');
  });
});
