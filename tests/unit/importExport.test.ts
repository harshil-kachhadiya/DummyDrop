import { describe, expect, it } from 'vitest';
import {
  applyImport,
  buildExport,
  DEFAULT_SETTINGS,
  exportFileName,
  memoryKV,
  normalizeSettings,
  parseImport,
  serializeExport,
  SettingsStore,
  SitesStore,
  type ExportFile,
  type Settings,
} from '../../src/core/storage';

const NOW = Date.UTC(2026, 9, 11);

function sample(): Settings {
  return normalizeSettings({
    ...DEFAULT_SETTINGS,
    locale: 'IN',
    modes: { phone: 'mine', email: 'randomMine' },
    values: { phone: ['9876543210', '9123456780'], email: ['a@example.com'] },
    profiles: [
      {
        id: 'p1',
        name: 'Test User 1',
        values: { firstName: 'Aarav', phone: '9876543210', email: 'aarav@example.com' },
      },
      { id: 'p2', name: 'Client Demo', values: {} },
    ],
    activeProfileId: 'p1',
    siteRules: { mode: 'blocklist', blocklist: ['bank.example.com'], allowlist: ['staging.example.org'] },
    theme: 'dark',
    onboarded: true,
    cardWarningAck: true,
  });
}

const exported = (s = sample()): ExportFile =>
  buildExport(s, { 'shop.example.com': { 'text|n:x': 'city' } }, new Date(NOW));
const text = (f: unknown): string => JSON.stringify(f);
const errorsOf = (t: string): string[] => {
  const r = parseImport(t, NOW);
  if (r.ok) throw new Error('expected failure');
  return r.errors;
};

describe('export', () => {
  it('produces a versioned file without local-only flags', () => {
    const file = exported();
    expect(file).toMatchObject({ app: 'FillWink', schemaVersion: 1, exportedAt: '2026-10-11T00:00:00.000Z' });
    expect(file.settings).not.toHaveProperty('onboarded');
    expect(file.settings).not.toHaveProperty('cardWarningAck');
    expect(file.settings.profiles).toHaveLength(2);
    expect(serializeExport(file).endsWith('\n')).toBe(true);
    expect(exportFileName(new Date(NOW))).toBe('fillwink-backup-2026-10-11.json');
  });

  it('round-trips through import unchanged', () => {
    const file = exported();
    const r = parseImport(serializeExport(file), NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.settings).toEqual(file.settings);
      expect(r.data.sites).toEqual(file.sites);
      expect(r.data.summary).toEqual({
        profiles: 2,
        customFields: 0,
        customValues: 3,
        siteChoices: 1,
        blockedSites: 1,
        allowedSites: 1,
      });
    }
  });
});

describe('import validation', () => {
  it('still imports a backup made when the extension was called DummyDrop', () => {
    const old = serializeExport(buildExport(DEFAULT_SETTINGS, {}, new Date(NOW))).replace(
      '"app": "FillWink"',
      '"app": "DummyDrop"',
    );
    expect(old).toContain('"app": "DummyDrop"');
    expect(parseImport(old, NOW).ok).toBe(true);
  });

  it('rejects non-JSON, foreign files and future versions with clear messages', () => {
    expect(errorsOf('not json {')[0]).toMatch(/isn't valid JSON/);
    expect(errorsOf('[]')[0]).toMatch(/isn't a FillWink backup/);
    expect(errorsOf(text({ app: 'Other', settings: {} }))[0]).toMatch(/isn't a FillWink backup/);
    expect(errorsOf(text({ app: 'FillWink', settings: {} }))[0]).toMatch(/schemaVersion/);
    expect(errorsOf(text({ app: 'FillWink', schemaVersion: 99, settings: {} }))[0]).toMatch(/newer version/);
    expect(errorsOf(text({ app: 'FillWink', schemaVersion: 1 }))[0]).toMatch(/no "settings"/);
    expect(errorsOf('x'.repeat(16 * 1024 * 1024 + 1))[0]).toMatch(/too large/);
  });

  it('applies the same rules as typing values in (a 9-digit phone is rejected with a fix)', () => {
    const f = exported();
    f.settings.values.phone = ['9876543210', '987654321'];
    const errors = errorsOf(text(f));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/settings\.values\.phone\[1\] "987654321": Enter 10 digits/);
  });

  it('validates profile values, names, ids and the active profile', () => {
    const f = exported();
    f.settings.profiles[0]!.values.email = 'not-an-email';
    f.settings.profiles[1]!.name = '';
    f.settings.activeProfileId = 'nope';
    const errors = errorsOf(text(f)).join('\n');
    expect(errors).toMatch(/Test User 1" email "not-an-email"/);
    expect(errors).toMatch(/profiles\[1\]\.name: use 1 to 80 characters/);
    expect(errors).toMatch(/activeProfileId: does not match any profile/);
  });

  it('validates locale, domains, password rules, modes, site rules, theme and site choices', () => {
    const f = exported() as unknown as { settings: Record<string, unknown>; sites: Record<string, unknown> };
    f.settings.locale = 'FR';
    f.settings.emailDomains = ['example.com', 'bad domain'];
    f.settings.password = { length: 2, upper: 'yes', lower: false, digits: false, symbols: false };
    f.settings.modes = { phone: 'sometimes', bogus: 'dummy' };
    f.settings.siteRules = { mode: 'both', blocklist: ['not a host!'] };
    f.settings.theme = 'neon';
    f.sites = { 'a.com': { fp: 'notAType' } };
    const errors = errorsOf(text(f)).join('\n');
    for (const needle of [
      'settings.locale: "FR"',
      'emailDomains[1]: "bad domain"',
      'password.length: use a whole number from 4 to 128',
      'password.upper: must be true or false',
      'settings.modes.phone: use "dummy"',
      'settings.modes.bogus: unknown field type',
      'siteRules.mode: use "blocklist" or "allowlist"',
      'siteRules.blocklist[0]: "not a host!"',
      'settings.theme: use',
      'sites.a.com["fp"]: "notAType"',
    ]) {
      expect(errors, needle).toContain(needle);
    }
  });

  it('requires at least one character class in password rules', () => {
    const f = exported();
    f.settings.password = { length: 12, upper: false, lower: false, digits: false, symbols: false };
    expect(errorsOf(text(f)).join()).toMatch(/enable at least one character type/);
  });

  it('caps how many problems it lists', () => {
    const f = exported();
    f.settings.values.phone = Array.from({ length: 40 }, () => '1');
    const errors = errorsOf(text(f));
    expect(errors.length).toBeLessThanOrEqual(16);
    expect(errors.at(-1)).toMatch(/and more problems/);
  });

  it('accepts a minimal valid file and fills sensible defaults', () => {
    const r = parseImport(
      text({
        app: 'FillWink',
        schemaVersion: 1,
        settings: {
          locale: 'US',
          emailDomains: ['Example.COM'],
          password: { length: 12, upper: true, lower: true, digits: true, symbols: false },
        },
      }),
      NOW,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.settings.emailDomains).toEqual(['example.com']);
      expect(r.data.settings.profiles).toEqual([]);
      expect(r.data.settings.siteRules).toEqual({ mode: 'blocklist', blocklist: [], allowlist: [] });
      expect(r.data.settings.theme).toBe('system');
    }
  });

  it('keeps values saved under another country, and says so', () => {
    const f = exported();
    f.settings.locale = 'US';
    f.settings.values = { phone: ['2125550143'] };
    f.settings.profiles = [];
    f.settings.activeProfileId = null;
    expect(parseImport(text(f), NOW).ok).toBe(true);
    f.settings.locale = 'IN';
    const other = parseImport(text(f), NOW);
    expect(other.ok && other.data.settings.values.phone).toEqual(['2125550143']);
    expect(other.ok && other.data.warnings.join()).toMatch(/1 value doesn't match .* kept as it is/);
  });

  it('accepts every backup FillWink itself can write', () => {
    const long = 'P'.repeat(80);
    const settings = normalizeSettings({
      ...DEFAULT_SETTINGS,
      password: { ...DEFAULT_SETTINGS.password, length: 20 },
      values: { password: ['Sh0rt!pass12'], cardExpiry: ['01/21'], phone: ['2125550143'] },
      profiles: [
        { id: 'a', name: long, values: { pincode: '10001' }, recorded: {} },
        { id: 'b', name: `${long} copy`, values: {}, recorded: {} },
      ],
      siteRules: { mode: 'blocklist', blocklist: ['my_app.example.com'], allowlist: [] },
      customFields: [{ id: 'live', name: 'Kept', keywords: [], values: [], mode: 'mine' }],
    });
    const file = buildExport(settings, {
      'example.com': { 'text|n:a': 'custom:deleted', 'text|n:b': 'custom:live', 'text|n:c': 'city' },
    });
    const r = parseImport(serializeExport(file), NOW);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.data.sites).toEqual({ 'example.com': { 'text|n:b': 'custom:live', 'text|n:c': 'city' } });
    expect(r.data.warnings.join()).toMatch(/1 type choice belongs to a field you have deleted/);
    expect(r.data.settings.siteRules.blocklist).toEqual(['my_app.example.com']);
    const names = r.data.settings.profiles.map((p) => p.name);
    expect(new Set(names).size).toBe(2);
    expect(names.every((n) => n.length <= 80)).toBe(true);
    const merged = applyImport(settings, {}, r.data, 'merge').settings.profiles.map((p) => p.name);
    expect(merged).toHaveLength(4);
    // The two that came in got names of their own.
    expect(new Set(merged).size).toBe(3);
  });
});

describe('applying an import', () => {
  const current = (): Settings =>
    normalizeSettings({
      ...DEFAULT_SETTINGS,
      locale: 'GB',
      theme: 'light',
      values: { phone: ['07700900111'], email: ['mine@example.com'] },
      modes: { email: 'mine' },
      profiles: [{ id: 'p1', name: 'Test User 1', values: { firstName: 'Local' } }],
      activeProfileId: 'p1',
      onboarded: true,
      cardWarningAck: true,
    });
  const imported = () => {
    const r = parseImport(serializeExport(exported()), NOW);
    if (!r.ok) throw new Error('bad fixture');
    return r.data;
  };

  it('replace: the file wins, local-only flags are kept', () => {
    const { settings, sites } = applyImport(current(), { 'old.com': { a: 'city' } }, imported(), 'replace');
    expect(settings.locale).toBe('IN');
    expect(settings.theme).toBe('dark');
    expect(settings.values.phone).toEqual(['9876543210', '9123456780']);
    expect(settings.profiles.map((p) => p.name)).toEqual(['Test User 1', 'Client Demo']);
    expect(settings.cardWarningAck).toBe(true);
    expect(settings.onboarded).toBe(true);
    expect(sites).toEqual({ 'shop.example.com': { 'text|n:x': 'city' } });
  });

  it('merge: keeps current settings, adds values/profiles/rules without duplicates or clashes', () => {
    let n = 0;
    const { settings, sites } = applyImport(
      current(),
      { 'shop.example.com': { 'text|n:x': 'state', other: 'city' } },
      imported(),
      'merge',
      () => `new-${++n}`,
    );
    expect(settings.locale).toBe('GB');
    expect(settings.theme).toBe('light');
    expect(settings.values.phone).toEqual(['07700900111', '9876543210', '9123456780']);
    expect(settings.values.email).toEqual(['mine@example.com', 'a@example.com']);
    expect(settings.modes).toEqual({ email: 'mine', phone: 'mine' });
    // Same name "Test User 1" and same id "p1": both get fresh identities.
    expect(settings.profiles.map((p) => p.name)).toEqual(['Test User 1', 'Test User 1 (2)', 'Client Demo']);
    expect(settings.profiles.map((p) => p.id)).toEqual(['p1', 'new-1', 'p2']);
    expect(settings.activeProfileId).toBe('p1');
    expect(settings.siteRules.blocklist).toEqual(['bank.example.com']);
    // Existing remembered choice wins; new ones are added.
    expect(sites['shop.example.com']).toEqual({ 'text|n:x': 'state', other: 'city' });
  });
});

describe('device-level settings', () => {
  it('keepOpen defaults to off and is repaired when damaged', () => {
    expect(normalizeSettings({}).keepOpen).toBe(false);
    expect(normalizeSettings({ keepOpen: 'yes' }).keepOpen).toBe(false);
    expect(normalizeSettings({ keepOpen: true }).keepOpen).toBe(true);
  });

  it('opens in the side panel by default, fades by default, and repairs bad values', () => {
    const d = normalizeSettings({});
    expect([d.openStyle, d.floatingFade]).toEqual(['panel', true]);
    expect(normalizeSettings({ openStyle: 'window', floatingFade: 'no' })).toMatchObject({
      openStyle: 'panel',
      floatingFade: true,
    });
    expect(normalizeSettings({ openStyle: 'floating', floatingFade: false })).toMatchObject({
      openStyle: 'floating',
      floatingFade: false,
    });
  });

  it('keeps the open style and fade out of backups, and imports never change them', () => {
    const settings = normalizeSettings({ ...sample(), openStyle: 'floating', floatingFade: false });
    const file = buildExport(settings, {}, new Date(NOW));
    expect(file.settings).not.toHaveProperty('openStyle');
    expect(file.settings).not.toHaveProperty('floatingFade');
    const r = parseImport(serializeExport(file), NOW);
    if (!r.ok) throw new Error('bad fixture');
    for (const mode of ['replace', 'merge'] as const) {
      expect(applyImport(settings, {}, r.data, mode).settings).toMatchObject({
        openStyle: 'floating',
        floatingFade: false,
      });
    }
  });

  it('is not exported, and an import never changes it', () => {
    const settings = normalizeSettings({ ...sample(), keepOpen: true });
    const file = buildExport(settings, {}, new Date(NOW));
    expect(file.settings).not.toHaveProperty('keepOpen');
    const r = parseImport(serializeExport(file), NOW);
    if (!r.ok) throw new Error('bad fixture');
    expect(applyImport(settings, {}, r.data, 'replace').settings.keepOpen).toBe(true);
    expect(applyImport(settings, {}, r.data, 'merge').settings.keepOpen).toBe(true);
    const off = normalizeSettings({ ...sample(), keepOpen: false });
    expect(applyImport(off, {}, r.data, 'replace').settings.keepOpen).toBe(false);
  });
});

describe('stores', () => {
  it('serialises quick consecutive updates without losing any', async () => {
    const store = new SettingsStore(memoryKV());
    await Promise.all(
      ['a.com', 'b.com', 'c.com', 'd.com'].map((h) => store.update((s) => void s.siteRules.blocklist.push(h))),
    );
    expect((await store.load()).siteRules.blocklist).toEqual(['a.com', 'b.com', 'c.com', 'd.com']);
  });

  it('repairs damaged stored data instead of crashing', async () => {
    const kv = memoryKV({
      'dd:settings': {
        locale: 'ZZ',
        theme: 7,
        password: { length: 9999, upper: false, lower: false, digits: false, symbols: false },
        profiles: 'x',
        emailDomains: ['nope'],
      },
    });
    const s = await new SettingsStore(kv).load();
    expect(s.locale).toBe('IN');
    expect(s.theme).toBe('system');
    expect(s.password).toMatchObject({ length: 128, lower: true });
    expect(s.profiles).toEqual([]);
    expect(s.emailDomains).toEqual(['example.com', 'example.org', 'test.com']);
  });

  it('notifies subscribers and resets everything', async () => {
    const kv = memoryKV();
    const store = new SettingsStore(kv);
    const sites = new SitesStore(kv);
    const seen: string[] = [];
    store.subscribe((s) => seen.push(s.theme));
    await store.update((s) => void (s.theme = 'dark'));
    await sites.setChoice('WWW.Shop.com', 'fp', 'city');
    expect(await sites.load()).toEqual({ 'shop.com': { fp: 'city' } });
    await sites.setChoice('shop.com', 'fp', null);
    expect(await sites.load()).toEqual({});
    await kv.set('dd:floating', { x: 10, y: 20 });
    await store.reset();
    expect((await store.load()).theme).toBe('system');
    expect(await kv.get('dd:floating')).toBeUndefined();
    expect(seen).toEqual(['dark', 'system']);
  });
});
