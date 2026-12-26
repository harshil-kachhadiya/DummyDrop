import { describe, expect, it } from 'vitest';
import { generatorOptions } from '../../src/core/app';
import {
  aliasAddress,
  DEFAULT_PASSWORD_RULES,
  generateIdentity,
  parseAliasBase,
  produceValue,
  Rng,
  type GeneratorOptions,
} from '../../src/core/generators';
import { applyImport, buildExport, normalizeSettings, parseImport, serializeExport } from '../../src/core/storage';

const NOW = Date.UTC(2026, 9, 11);
const opts = (alias?: string): GeneratorOptions => ({
  locale: 'IN',
  emailDomains: ['example.com'],
  password: DEFAULT_PASSWORD_RULES,
  fillUnknown: true,
  ...(alias ? { emailAlias: alias } : {}),
  now: NOW,
});

describe('plus addressing', () => {
  it('reads a mailbox and domain, dropping any +tag it already had', () => {
    expect(parseAliasBase('me@gmail.com')).toEqual({ local: 'me', domain: 'gmail.com' });
    expect(parseAliasBase('  Me.Name+old@GMAIL.com ')).toEqual({ local: 'Me.Name', domain: 'gmail.com' });
    for (const bad of ['', 'me', 'me@', '@gmail.com', 'me@gmail', 'me@@gmail.com', 'a b@gmail.com', 'me@-x.com']) {
      expect(parseAliasBase(bad), bad).toBeNull();
    }
    expect(parseAliasBase(`${'a'.repeat(250)}@x.com`)).toBeNull();
  });

  it('builds me+tag@domain', () => {
    expect(aliasAddress('me@gmail.com', 'aarav482')).toBe('me+aarav482@gmail.com');
    expect(aliasAddress('me+old@gmail.com', 'x1')).toBe('me+x1@gmail.com');
    expect(aliasAddress('nope', 'x')).toBeNull();
  });
});

describe('generated identity with an alias', () => {
  it('uses your address with a name-based tag, one address per identity', () => {
    const id = generateIdentity(new Rng(4), opts('me@gmail.com'));
    expect(id.values.email).toMatch(/^me\+[a-z]+\d{3}@gmail\.com$/);
    expect(id.values.email).toContain(id.values.firstName.toLowerCase());
    expect(generateIdentity(new Rng(4), opts('me@gmail.com')).values.email).toBe(id.values.email);
  });

  it('changes nothing else about the identity, and differs between identities', () => {
    const plain = generateIdentity(new Rng(9), opts());
    const aliased = generateIdentity(new Rng(9), opts('me@gmail.com'));
    const without = (v: Record<string, string>): Record<string, string> =>
      Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'email'));
    expect(without(aliased.values)).toEqual(without(plain.values));
    expect(plain.values.email).toContain('@example.com');
    const tags = new Set(
      Array.from({ length: 30 }, (_, i) => generateIdentity(new Rng(i), opts('me@gmail.com')).values.email),
    );
    expect(tags.size).toBeGreaterThan(20);
  });

  it('ignores a base that is not an address', () => {
    expect(generateIdentity(new Rng(2), opts('not-an-address')).values.email).toContain('@example.com');
  });
});

describe('filling an email field', () => {
  const ctx = (alias?: string) => ({
    identity: generateIdentity(new Rng(5), opts(alias)),
    rng: new Rng(1),
    opts: opts(alias),
  });
  const spec = (constraints = {}) => ({ type: 'email' as const, inputType: 'email', constraints });

  it('fills the alias address', () => {
    const r = produceValue(spec(), ctx('me@gmail.com'));
    expect(r.ok && /^me\+[a-z]+\d{3}@gmail\.com$/.test(r.value)).toBe(true);
  });

  it('skips with a clear reason, never a made-up address, when a field refuses "+"', () => {
    const r = produceValue(spec({ pattern: '[A-Za-z0-9._]+@[a-z.]+' }), ctx('me@gmail.com'));
    expect(r).toEqual({ ok: false, reason: "This field doesn't accept an address with a + alias" });
    expect(produceValue(spec({ maxLength: 5 }), ctx('me@gmail.com'))).toMatchObject({ ok: false });
  });

  it('still honours your own saved emails over the alias', () => {
    const r = produceValue(spec(), ctx('me@gmail.com'), ['saved@example.org']);
    expect(r).toEqual({ ok: true, value: 'saved@example.org' });
  });

  it('is not applied while the setting is off or the address is invalid', () => {
    const on = normalizeSettings({ emailAlias: { enabled: true, address: 'me@gmail.com' } });
    expect(generatorOptions(on).emailAlias).toBe('me@gmail.com');
    expect(
      generatorOptions(normalizeSettings({ emailAlias: { enabled: false, address: 'me@gmail.com' } })).emailAlias,
    ).toBeUndefined();
    expect(
      generatorOptions(normalizeSettings({ emailAlias: { enabled: true, address: 'oops' } })).emailAlias,
    ).toBeUndefined();
    expect(generatorOptions(normalizeSettings({})).emailAlias).toBeUndefined();
  });
});

describe('stored and exported', () => {
  const withAlias = normalizeSettings({ onboarded: true, emailAlias: { enabled: true, address: 'me@gmail.com' } });

  it('keeps the setting through storage normalisation, trimming and capping the address', () => {
    expect(withAlias.emailAlias).toEqual({ enabled: true, address: 'me@gmail.com' });
    expect(normalizeSettings({ emailAlias: { enabled: 'yes', address: 5 } }).emailAlias).toEqual({
      enabled: false,
      address: '',
    });
    expect(normalizeSettings({ emailAlias: { address: `${'a'.repeat(300)}` } }).emailAlias.address).toHaveLength(254);
  });

  it('round-trips through export and import, and leaves out an unfinished address, saying so', () => {
    const text = serializeExport(buildExport(withAlias, {}, new Date(NOW)));
    const ok = parseImport(text, NOW);
    expect(ok.ok && ok.data.settings.emailAlias).toEqual({ enabled: true, address: 'me@gmail.com' });

    const file = JSON.parse(text) as { settings: { emailAlias: { address: string } } };
    file.settings.emailAlias.address = 'nope';
    const half = parseImport(JSON.stringify(file), NOW);
    expect(half.ok && half.data.settings.emailAlias.enabled).toBe(false);
    expect(half.ok && half.data.warnings.join()).toMatch(/email address in the backup is not complete/);
  });

  it('merge keeps your own address when you have one, and fills it in when you do not', () => {
    const parsed = parseImport(serializeExport(buildExport(withAlias, {}, new Date(NOW))), NOW);
    if (!parsed.ok) throw new Error('parse');
    const mine = normalizeSettings({ emailAlias: { enabled: true, address: 'other@outlook.com' } });
    expect(applyImport(mine, {}, parsed.data, 'merge').settings.emailAlias.address).toBe('other@outlook.com');
    expect(applyImport(normalizeSettings({}), {}, parsed.data, 'merge').settings.emailAlias.address).toBe(
      'me@gmail.com',
    );
    expect(applyImport(mine, {}, parsed.data, 'replace').settings.emailAlias.address).toBe('me@gmail.com');
  });
});
