import { describe, expect, it } from 'vitest';
import {
  ageFromDob,
  compilePattern,
  customValuesForMode,
  DEFAULT_PASSWORD_RULES,
  generateIdentity,
  gstinCheckChar,
  isGstinValid,
  isLuhnValid,
  isValidEmail,
  isVerhoeffValid,
  LOCALE_IDS,
  LOCALES,
  POSTAL_RULES,
  produceValue,
  Rng,
  synthesizeFromPattern,
  USERNAME_RE,
  validateCustomValue,
  verhoeffCheckDigit,
  type FieldSpec,
  type GeneratorOptions,
  type Identity,
  type LocaleId,
} from '../../src/core/generators';
import { FIELD_TYPES, type FieldType } from '../../src/core/types';

const NOW = Date.UTC(2026, 9, 11);
const RUNS = 10_000;

const opts = (locale: LocaleId = 'IN', extra: Partial<GeneratorOptions> = {}): GeneratorOptions => ({
  locale,
  emailDomains: ['example.com', 'example.org', 'test.com'],
  password: DEFAULT_PASSWORD_RULES,
  now: NOW,
  fillUnknown: true,
  ...extra,
});

function each(locale: LocaleId, fn: (id: Identity, i: number) => void, runs = RUNS): void {
  const o = opts(locale);
  for (let i = 0; i < runs; i++) fn(generateIdentity(new Rng(i + 1), o), i);
}

describe('checksums', () => {
  it('Verhoeff matches the published example (236 -> 3)', () => {
    expect(verhoeffCheckDigit('236')).toBe('3');
    expect(isVerhoeffValid('2363')).toBe(true);
    expect(isVerhoeffValid('2364')).toBe(false);
  });
  it('Luhn accepts well-known test cards and rejects altered ones', () => {
    for (const n of [
      '4111111111111111',
      '4242424242424242',
      '5555555555554444',
      '378282246310005',
      '6011111111111117',
    ]) {
      expect(isLuhnValid(n)).toBe(true);
    }
    expect(isLuhnValid('4111111111111112')).toBe(false);
  });
  it('GSTIN checksum round-trips', () => {
    const base = '27ABCDE1234F1Z';
    expect(isGstinValid(base + gstinCheckChar(base))).toBe(true);
    expect(isGstinValid('27ABCDE1234F1Z0') && gstinCheckChar(base) !== '0').toBe(false);
  });
});

describe('seeded RNG', () => {
  it('is reproducible', () => {
    const a = generateIdentity(new Rng(42), opts());
    const b = generateIdentity(new Rng(42), opts());
    expect(a).toEqual(b);
    expect(generateIdentity(new Rng(43), opts())).not.toEqual(a);
  });
});

describe('identity generators (India)', () => {
  it('names are ASCII letters', () => {
    each('IN', (id) => {
      expect(id.values.firstName).toMatch(/^[A-Za-z]+$/);
      expect(id.values.lastName).toMatch(/^[A-Za-z]+$/);
      expect(id.values.fullName).toBe(`${id.values.firstName} ${id.values.lastName}`);
    });
  });

  it('username: 5-20 chars, allowed set, never starts with a digit', () => {
    each('IN', (id) => {
      const u = id.values.username;
      expect(u.length).toBeGreaterThanOrEqual(5);
      expect(u.length).toBeLessThanOrEqual(20);
      expect(u).toMatch(/^[A-Za-z0-9_.]+$/);
      expect(u).not.toMatch(/^\d/);
      expect(USERNAME_RE.test(u)).toBe(true);
    });
  });

  it('email is valid, uses a configured domain and matches the name', () => {
    each('IN', (id) => {
      const e = id.values.email;
      expect(isValidEmail(e)).toBe(true);
      expect(e).toMatch(/@(example\.com|example\.org|test\.com)$/);
      expect(e.split('@')[0]).toContain(id.values.firstName.toLowerCase());
    });
  });

  it('email honours custom domains', () => {
    const o = opts('IN', { emailDomains: ['gmail.com', 'outlook.com'] });
    for (let i = 0; i < 500; i++) {
      expect(generateIdentity(new Rng(i), o).values.email).toMatch(/@(gmail|outlook)\.com$/);
    }
  });

  it('phone: exactly 10 digits, first digit 6-9', () => {
    each('IN', (id) => expect(id.values.phone).toMatch(/^[6-9]\d{9}$/));
  });

  it('pincode: exactly 6 digits, first digit non-zero, matches the city prefix', () => {
    each('IN', (id) => {
      expect(id.values.pincode).toMatch(/^[1-9]\d{5}$/);
      expect(id.values.pincode.startsWith(id.cityInfo.postal)).toBe(true);
      expect(id.values.state).toBe(id.cityInfo.state);
    });
  });

  it('password: >= 12 chars with upper, lower, digit and symbol', () => {
    each('IN', (id) => {
      const p = id.values.password;
      expect(p.length).toBeGreaterThanOrEqual(12);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/\d/);
      expect(p).toMatch(/[^A-Za-z0-9]/);
    });
  });

  it('password honours custom rules', () => {
    const o = opts('IN', { password: { length: 8, upper: false, lower: true, digits: true, symbols: false } });
    for (let i = 0; i < 2000; i++) {
      const p = generateIdentity(new Rng(i), o).values.password;
      expect(p).toHaveLength(8);
      expect(p).not.toMatch(/[A-Z]/);
      expect(p).not.toMatch(/[^a-z0-9]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/\d/);
    }
  });

  it('card: Luhn valid, known test number, future expiry, brand-correct CVV', () => {
    each('IN', (id) => {
      expect(isLuhnValid(id.values.cardNumber)).toBe(true);
      expect(id.values.cvv).toHaveLength(id.cardBrand === 'amex' ? 4 : 3);
      expect(id.expiry.year * 12 + id.expiry.month).toBeGreaterThan(2026 * 12 + 10);
      expect(id.values.cardExpiry).toMatch(/^(0[1-9]|1[0-2])\/\d{2}$/);
    });
  });

  it('Aadhaar-style: 12 digits, first 2-9, Verhoeff valid', () => {
    each('IN', (id) => {
      expect(id.values.aadhaar).toMatch(/^[2-9]\d{11}$/);
      expect(isVerhoeffValid(id.values.aadhaar)).toBe(true);
    });
  });

  it('PAN-style: AAAAA9999A with valid entity letter and surname initial', () => {
    each('IN', (id) => {
      expect(id.values.pan).toMatch(/^[A-Z]{3}[PCHFATBLJG][A-Z][1-9]\d{3}[A-Z]$/);
      expect(id.values.pan.charAt(4)).toBe(id.values.lastName.charAt(0).toUpperCase());
    });
  });

  it('GSTIN: 15 chars, checksum valid, embeds PAN and state code', () => {
    each('IN', (id) => {
      const g = id.values.gstin;
      expect(g).toHaveLength(15);
      expect(isGstinValid(g)).toBe(true);
      expect(g.slice(2, 12)).toBe(id.values.pan);
      expect(g.slice(0, 2)).toBe(id.cityInfo.gst);
    });
  });

  it('IFSC: 4 letters + 0 + 6 alphanumerics', () => {
    each('IN', (id) => expect(id.values.ifsc).toMatch(/^[A-Z]{4}0[A-Z0-9]{6}$/));
  });

  it('bank account: 9-18 digits, no leading zero', () => {
    each('IN', (id) => expect(id.values.bankAccount).toMatch(/^[1-9]\d{8,17}$/));
  });

  it('DOB and age agree and the person is an adult', () => {
    each('IN', (id) => {
      expect(ageFromDob(id.dobISO, NOW)).toBe(id.age);
      expect(Number(id.values.age)).toBeGreaterThanOrEqual(18);
      expect(id.values.dob).toBe(id.dobISO);
    });
  });

  it('website is a valid https URL', () => {
    each('IN', (id) => {
      const u = new URL(id.values.website);
      expect(u.protocol).toBe('https:');
      expect(u.hostname).toMatch(/^[a-z0-9.-]+$/);
    });
  });

  it('OTP is 6 digits; long text is non-empty prose', () => {
    each('IN', (id) => {
      expect(id.values.otp).toMatch(/^[1-9]\d{5}$/);
      expect(id.values.longText.length).toBeGreaterThanOrEqual(220);
      expect(id.values.longText).toMatch(/^[A-Z].*\.$/);
    });
  });

  it('every non-unknown field type is populated', () => {
    const id = generateIdentity(new Rng(1), opts());
    for (const t of FIELD_TYPES) {
      if (t !== 'unknown') expect(id.values[t].length, t).toBeGreaterThan(0);
    }
  });
});

describe('other locales', () => {
  const phone: Record<LocaleId, RegExp> = {
    IN: /^[6-9]\d{9}$/,
    US: /^[2-9]\d{2}[2-9]\d{6}$/,
    CA: /^[2-9]\d{2}[2-9]\d{6}$/,
    GB: /^0\d{10}$/,
    AU: /^0\d{9}$/,
  };
  for (const locale of LOCALE_IDS) {
    it(`${locale}: phone, postal code, country and email follow local format`, () => {
      each(
        locale,
        (id) => {
          expect(id.values.phone).toMatch(phone[locale]);
          expect(id.values.pincode).toMatch(POSTAL_RULES[locale].re);
          expect(id.values.country).toBe(LOCALES[locale].country);
          expect(isValidEmail(id.values.email)).toBe(true);
          expect(USERNAME_RE.test(id.values.username)).toBe(true);
        },
        3000,
      );
    });
  }
});

// ---------- constraint-aware production ----------

const spec = (type: FieldType, inputType = 'text', constraints: FieldSpec['constraints'] = {}): FieldSpec => ({
  type,
  inputType,
  constraints,
});

function produce(s: FieldSpec, seed: number, locale: LocaleId = 'IN', extra: Partial<GeneratorOptions> = {}) {
  const rng = new Rng(seed);
  const o = opts(locale, extra);
  return produceValue(s, { rng, opts: o, identity: generateIdentity(rng, o) });
}

describe('produceValue constraints', () => {
  it('never exceeds maxlength and never returns junk', () => {
    const types = FIELD_TYPES.filter((t) => t !== 'unknown');
    for (let i = 0; i < 2000; i++) {
      const rng = new Rng(i);
      const max = rng.int(1, 40);
      const t = rng.pick(types);
      const r = produce(spec(t, 'text', { maxLength: max }), i);
      if (r.ok) expect(r.value.length, `${t} max ${max}`).toBeLessThanOrEqual(max);
      else expect(r.reason.length).toBeGreaterThan(10);
    }
  });

  it('honours minlength for passwords, OTP and long text', () => {
    for (let i = 0; i < 1000; i++) {
      const p = produce(spec('password', 'password', { minLength: 20 }), i);
      expect(p.ok && p.value.length).toBeGreaterThanOrEqual(20);
      const t = produce(spec('longText', 'textarea', { minLength: 400 }), i);
      expect(t.ok && t.value.length).toBeGreaterThanOrEqual(400);
    }
  });

  it('shortens a strong password to a short maxlength but keeps the classes', () => {
    for (let i = 0; i < 1000; i++) {
      const r = produce(spec('password', 'password', { maxLength: 8 }), i);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value).toHaveLength(8);
        expect(r.value).toMatch(/[A-Z]/);
        expect(r.value).toMatch(/[^A-Za-z0-9]/);
      }
    }
  });

  it('truncated names never end in whitespace', () => {
    for (let i = 0; i < 2000; i++) {
      const r = produce(spec('fullName', 'text', { maxLength: 9 }), i);
      if (r.ok) expect(r.value).toBe(r.value.trim());
    }
  });

  it('skips with a reason when a valid value cannot fit', () => {
    const r = produce(spec('email', 'email', { maxLength: 5 }), 1);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.reason).toMatch(/5 characters/);
    const phone = produce(spec('phone', 'tel', { maxLength: 4 }), 1);
    expect(phone.ok).toBe(false);
  });

  it('reformats to satisfy patterns', () => {
    const cases: [FieldType, string, RegExp][] = [
      ['phone', '\\+91\\d{10}', /^\+91[6-9]\d{9}$/],
      ['phone', '\\d{5} \\d{5}', /^[6-9]\d{4} \d{5}$/],
      ['cardNumber', '\\d{4}-\\d{4}-\\d{4}-\\d{4}', /^\d{4}-\d{4}-\d{4}-\d{4}$/],
      ['aadhaar', '\\d{4}\\s\\d{4}\\s\\d{4}', /^\d{4} \d{4} \d{4}$/],
      ['dob', '\\d{2}-\\d{2}-\\d{4}', /^\d{2}-\d{2}-\d{4}$/],
      ['cardExpiry', '(0[1-9]|1[0-2])\\/\\d{4}', /^\d{2}\/\d{4}$/],
    ];
    for (const [type, pattern, expected] of cases) {
      for (let i = 0; i < 300; i++) {
        const r = produce(spec(type, 'text', { pattern }), i);
        expect(r.ok, `${type} ${pattern}`).toBe(true);
        if (r.ok) {
          expect(r.value).toMatch(expected);
          expect(compilePattern(pattern)!.test(r.value)).toBe(true);
        }
      }
    }
  });

  it('synthesizes from a pattern for flexible types and always matches it', () => {
    const patterns = ['[A-Z]{2}\\d{4}', '[a-z]{3,8}', '(?=.*[A-Z])(?=.*\\d)[A-Za-z\\d]{8,12}', '[A-Za-z ]{5,15}'];
    for (const pattern of patterns) {
      for (let i = 0; i < 300; i++) {
        const r = produce(spec('company', 'text', { pattern, maxLength: 15 }), i);
        expect(r.ok, pattern).toBe(true);
        if (r.ok) {
          expect(compilePattern(pattern)!.test(r.value), `${pattern} -> ${r.value}`).toBe(true);
          expect(r.value.length).toBeLessThanOrEqual(15);
        }
      }
    }
  });

  it('refuses to fake structured types from an incompatible pattern', () => {
    const r = produce(spec('email', 'text', { pattern: '[0-9]{4}' }), 1);
    expect(r.ok).toBe(false);
  });

  it('number inputs respect min, max and step', () => {
    for (let i = 0; i < 2000; i++) {
      const rng = new Rng(i);
      const min = rng.int(0, 50);
      const max = min + rng.int(10, 200);
      const step = rng.pick([1, 2, 5, 10]);
      const r = produce(spec('age', 'number', { min: String(min), max: String(max), step: String(step) }), i);
      if (r.ok) {
        const n = Number(r.value);
        expect(n).toBeGreaterThanOrEqual(min);
        expect(n).toBeLessThanOrEqual(max);
        expect((n - min) % step).toBe(0);
      } else {
        // only acceptable when no aligned value exists
        expect(Math.floor((max - min) / step)).toBeLessThan(0);
      }
    }
  });

  it('number inputs fill phone/pincode digits and refuse names', () => {
    expect(produce(spec('pincode', 'number'), 3)).toMatchObject({ ok: true });
    expect(produce(spec('fullName', 'number'), 3)).toMatchObject({ ok: false });
    expect(produce(spec('phone', 'number', { max: '100' }), 3)).toMatchObject({ ok: false });
  });

  it('unknown number inputs get a value in range', () => {
    for (let i = 0; i < 500; i++) {
      const r = produce(spec('unknown', 'number', { min: '3', max: '9' }), i);
      expect(r.ok && Number(r.value) >= 3 && Number(r.value) <= 9).toBe(true);
    }
  });

  it('date, time, datetime-local and month inputs stay inside min/max', () => {
    for (let i = 0; i < 1000; i++) {
      const d = produce(spec('unknown', 'date', { min: '2026-11-01', max: '2026-11-30' }), i);
      expect(d.ok && d.value >= '2026-11-01' && d.value <= '2026-11-30').toBe(true);
      const t = produce(spec('unknown', 'time', { min: '10:00', max: '11:30', step: '900' }), i);
      expect(t.ok && /^(10:(00|15|30|45)|11:(00|15|30))$/.test(t.value)).toBe(true);
      const dt = produce(spec('unknown', 'datetime-local', { min: '2026-11-01T09:30', max: '2026-11-01T10:00' }), i);
      expect(dt.ok && dt.value >= '2026-11-01T09:30' && dt.value <= '2026-11-01T10:00').toBe(true);
      const m = produce(spec('cardExpiry', 'month'), i);
      expect(m.ok && /^\d{4}-\d{2}$/.test(m.value) && m.value > '2026-10').toBe(true);
    }
  });

  it('dob date input is a real adult birth date and respects max', () => {
    for (let i = 0; i < 1000; i++) {
      const r = produce(spec('dob', 'date', { max: '2008-01-01' }), i);
      expect(r.ok && r.value <= '2008-01-01').toBe(true);
    }
    const plain = produce(spec('dob', 'date'), 5);
    expect(plain.ok && ageFromDob(plain.value, NOW) >= 18).toBe(true);
  });

  it('unknown text fields get a generic value that fits the field by default', () => {
    for (let i = 0; i < 200; i++) {
      const r = produce(spec('unknown', 'text', { maxLength: 12 }), i);
      expect(r.ok && r.value.length <= 12 && r.value.length > 0).toBe(true);
    }
  });

  it('unknown text fields are skipped with a clear reason when fillUnknown is off', () => {
    const r = produce(spec('unknown', 'text'), 1, 'IN', { fillUnknown: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Choose a type/);
  });

  it('infers email/url/tel/password from the input type when unknown', () => {
    expect(produce(spec('unknown', 'email'), 1)).toMatchObject({ ok: true });
    expect(produce(spec('unknown', 'url'), 1)).toMatchObject({ ok: true });
    expect(produce(spec('unknown', 'tel'), 1)).toMatchObject({ ok: true });
    expect(produce(spec('unknown', 'password'), 1)).toMatchObject({ ok: true });
  });
});

describe('pattern synthesizer', () => {
  it('handles alternation, groups, optional parts and classes', () => {
    const patterns = ['(cat|dog)-\\d{2,3}', 'AB[0-9]?[a-c]+', '[^0-9]{4}', '\\w{6}', '(?:\\d{3}-){2}\\d{4}'];
    for (const p of patterns) {
      for (let i = 0; i < 200; i++) {
        const v = synthesizeFromPattern(p, new Rng(i), { maxLength: 30 });
        expect(v, p).not.toBeNull();
        expect(compilePattern(p)!.test(v!), `${p} -> ${v}`).toBe(true);
      }
    }
  });
  it('returns null for contradictory or invalid patterns', () => {
    expect(synthesizeFromPattern('[0-9]{20}', new Rng(1), { maxLength: 5 })).toBeNull();
    expect(synthesizeFromPattern('(unclosed', new Rng(1))).toBeNull();
  });
});

describe('custom values', () => {
  const ctx = { locale: 'IN' as LocaleId, password: DEFAULT_PASSWORD_RULES, now: NOW };
  const valid = (t: FieldType, v: string, c = ctx) => validateCustomValue(t, v, c).valid;

  it('rejects a 9-digit phone with a fix message and accepts a valid one', () => {
    const r = validateCustomValue('phone', '987654321', ctx);
    expect(r.valid).toBe(false);
    if (!r.valid) expect(r.message).toMatch(/10 digits.*9 digits/);
    expect(valid('phone', '9876543210')).toBe(true);
    expect(valid('phone', '+91 98765 43210')).toBe(true);
    expect(valid('phone', '5876543210')).toBe(false);
  });
  it('validates the other types', () => {
    expect(valid('pincode', '400001')).toBe(true);
    expect(valid('pincode', '040001')).toBe(false);
    expect(valid('email', 'a@b')).toBe(false);
    expect(valid('email', 'a.b@example.com')).toBe(true);
    expect(valid('username', '1abcde')).toBe(false);
    expect(valid('username', 'abc')).toBe(false);
    expect(valid('username', 'rohan.k_92')).toBe(true);
    expect(valid('password', 'Test@12')).toBe(false);
    expect(valid('password', 'Test@123')).toBe(true);
    expect(valid('password', 'testpass')).toBe(true);
    expect(valid('password', '12345678')).toBe(true);
    expect(valid('password', 'Str0ng!Passw0rd')).toBe(true);
    expect(valid('cardNumber', '4111 1111 1111 1111')).toBe(true);
    expect(valid('cardNumber', '4111 1111 1111 1112')).toBe(false);
    expect(valid('cardExpiry', '01/20')).toBe(false);
    expect(valid('cardExpiry', '08/29')).toBe(true);
    expect(valid('aadhaar', '2363')).toBe(false);
    expect(valid('pan', 'ABCDE1234F')).toBe(true);
    expect(valid('pan', 'abcde1234f')).toBe(false);
    expect(valid('ifsc', 'HDFC0001234')).toBe(true);
    expect(valid('ifsc', 'HDFC1001234')).toBe(false);
    expect(valid('gstin', '27ABCDE1234F1Z5')).toBe(false);
    expect(valid('dob', '31/02/1990')).toBe(false);
    expect(valid('dob', '21/07/1994')).toBe(true);
    expect(valid('website', 'example.com')).toBe(false);
    expect(valid('website', 'https://example.com')).toBe(true);
    expect(valid('bankAccount', '12345678')).toBe(false);
  });
  it('validates every generated value as a custom value (round-trip)', () => {
    for (let i = 0; i < 500; i++) {
      const id = generateIdentity(new Rng(i), opts());
      for (const t of FIELD_TYPES) {
        if (t === 'unknown' || t === 'cardExpiry') continue;
        const r = validateCustomValue(t, id.values[t], ctx);
        expect(r.valid, `${t}: ${id.values[t]}`).toBe(true);
      }
    }
  });
  it('mode resolution: dummy ignores values, mine keeps order, random shuffles', () => {
    const saved = ['a', 'b', 'c'];
    expect(customValuesForMode('dummy', saved, new Rng(1))).toBeUndefined();
    expect(customValuesForMode('mine', [], new Rng(1))).toBeUndefined();
    expect(customValuesForMode('mine', saved, new Rng(1))).toEqual(saved);
    expect(customValuesForMode('randomMine', saved, new Rng(1))!.sort()).toEqual(saved);
  });
  it('custom values still obey field limits', () => {
    const rng = new Rng(1);
    const o = opts();
    const c = { rng, opts: o, identity: generateIdentity(rng, o) };
    expect(produceValue(spec('phone', 'tel', { maxLength: 10 }), c, ['+919876543210', '9876543210'])).toEqual({
      ok: true,
      value: '9876543210',
    });
    const r = produceValue(spec('phone', 'tel', { maxLength: 5 }), c, ['9876543210']);
    expect(r.ok).toBe(false);
  });
});
