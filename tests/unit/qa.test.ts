import { afterEach, describe, expect, it } from 'vitest';
import { fieldKey, FillEngine, type FillRequest, type TrackedField } from '../../src/core/fill';
import {
  DEFAULT_PASSWORD_RULES,
  generateIdentity,
  produceQaValue,
  QA_MODES,
  Rng,
  validateCustomValue,
  type FieldSpec,
  type GeneratorOptions,
  type QaMode,
} from '../../src/core/generators';
import { requiredKeys } from '../../src/core/app';
import { FieldScanner } from '../../src/core/scanner';
import type { FieldType } from '../../src/core/types';

const opts: GeneratorOptions = {
  locale: 'IN',
  emailDomains: ['example.com'],
  password: DEFAULT_PASSWORD_RULES,
  now: Date.UTC(2026, 9, 11),
  fillUnknown: true,
};
const identity = generateIdentity(new Rng(3), opts);
const ctx = () => ({ identity, rng: new Rng(5), opts });

const spec = (type: FieldSpec['type'], inputType = 'text', constraints: FieldSpec['constraints'] = {}): FieldSpec => ({
  type,
  inputType,
  constraints,
});
const value = (s: FieldSpec, mode: QaMode): string => {
  const r = produceQaValue(s, mode, ctx());
  if (!r.ok) throw new Error(`${mode}: ${r.reason}`);
  return r.value;
};
const len = (s: string): number => Array.from(s).length;

describe('QA test values', () => {
  it('invalid values really are refused by the validator, for every type that has one', () => {
    const checks: FieldType[] = [
      'email',
      'phone',
      'pincode',
      'cvv',
      'otp',
      'aadhaar',
      'pan',
      'ifsc',
      'bankAccount',
      'cardNumber',
      'website',
    ];
    const vctx = { locale: 'IN' as const, password: DEFAULT_PASSWORD_RULES, now: opts.now };
    for (const type of checks) {
      for (let seed = 0; seed < 12; seed++) {
        const r = produceQaValue(spec(type), 'invalid', { identity, rng: new Rng(seed), opts });
        expect(r.ok, type).toBe(true);
        if (r.ok) expect(validateCustomValue(type, r.value, vctx).valid, `${type}: ${r.value}`).toBe(false);
      }
    }
  });

  it('a field that states a minimum length gets one character less', () => {
    expect(value(spec('firstName', 'text', { minLength: 6 }), 'invalid')).toBe('aaaaa');
  });

  it('maximum length is exactly the field limit, and one over is one more', () => {
    for (const type of ['firstName', 'company', 'username', 'longText'] as FieldType[]) {
      expect(len(value(spec(type, 'text', { maxLength: 20 }), 'max')), type).toBe(20);
      expect(len(value(spec(type, 'text', { maxLength: 20 }), 'over')), type).toBe(21);
    }
    expect(value(spec('phone', 'tel', { maxLength: 12 }), 'max')).toMatch(/^\d{12}$/);
    expect(value(spec('phone', 'tel', { maxLength: 12 }), 'over')).toMatch(/^\d{13}$/);
    const email = value(spec('email', 'email', { maxLength: 40 }), 'max');
    expect(email).toHaveLength(40);
    expect(email).toMatch(/^a+@example\.com$/);
    expect(value(spec('email', 'email', { maxLength: 40 }), 'over')).toHaveLength(41);
  });

  it('with no stated limit, "max" uses a long default and "over" says there is nothing to go past', () => {
    expect(len(value(spec('firstName'), 'max'))).toBe(255);
    expect(len(value(spec('longText', 'textarea'), 'max'))).toBe(5000);
    const r = produceQaValue(spec('firstName'), 'over', ctx());
    expect(r).toEqual({ ok: false, reason: 'This field has no maximum length to go past' });
  });

  it('special characters and Unicode fit the field and keep emoji whole', () => {
    expect(value(spec('fullName'), 'special')).toContain('<b>');
    expect(value(spec('fullName'), 'unicode')).toContain('🙂');
    const cut = value(spec('fullName', 'text', { maxLength: 29 }), 'unicode');
    expect(len(cut)).toBeLessThanOrEqual(29);
    expect(cut).not.toMatch(/[\uD800-\uDBFF]$/); // never half an emoji
    expect(value(spec('email', 'email'), 'special')).toBe("o'brien+test&co@example.com");
  });

  it('spaces mode wraps a valid value in spaces without exceeding the limit', () => {
    const v = value(spec('firstName', 'text', { maxLength: 10 }), 'spaces');
    expect(v.startsWith('  ')).toBe(true);
    expect(v.endsWith('  ')).toBe(true);
    expect(len(v)).toBeLessThanOrEqual(10);
  });

  it('number and date pickers get boundary values the browser can hold', () => {
    const num = (c: FieldSpec['constraints']) => spec('age', 'number', c);
    expect(value(num({ min: '18', max: '60' }), 'invalid')).toBe('17');
    expect(value(num({ max: '60' }), 'invalid')).toBe('61');
    expect(value(num({}), 'invalid')).toBe('-1');
    expect(value(num({ max: '60' }), 'max')).toBe('60');
    expect(value(num({ max: '60' }), 'over')).toBe('61');
    expect(produceQaValue(num({}), 'over', ctx()).ok).toBe(false);
    const date = (c: FieldSpec['constraints']) => spec('dob', 'date', c);
    expect(value(date({ max: '2026-10-11' }), 'invalid')).toBe('2026-10-12');
    expect(value(date({ min: '2000-01-01' }), 'invalid')).toBe('1999-12-31');
    expect(value(date({ max: '2026-12-31' }), 'over')).toBe('2027-01-01');
    expect(value(date({}), 'special')).toBe('2024-02-29');
    // a time picker only holds real times
    expect(produceQaValue(spec('currentTime', 'time'), 'invalid', ctx()).ok).toBe(false);
  });

  it('every mode gives a result or a plain reason for every common type', () => {
    for (const mode of QA_MODES) {
      for (const type of [
        'firstName',
        'email',
        'phone',
        'password',
        'dob',
        'cardExpiry',
        'website',
        'age',
        'unknown',
        'custom',
      ] as const) {
        const r = produceQaValue(spec(type, 'text', { maxLength: 30 }), mode, ctx());
        if (r.ok) expect(typeof r.value).toBe('string');
        else expect(r.reason.length).toBeGreaterThan(5);
      }
    }
  });
});

const FORM = `
  <form>
    <label for="n">Full name</label><input id="n" name="fullname" required maxlength="12">
    <label for="e">Email</label><input id="e" name="email" type="email" required>
    <label for="p">Mobile number</label><input id="p" name="mobile" type="tel" maxlength="10">
    <label for="a">Age</label><input id="a" name="age" type="number" min="18" max="60">
    <label for="c">Country</label>
    <select id="c" name="country" required><option value="">Select a country</option><option>India</option><option>Canada</option><option>Japan</option></select>
    <fieldset><legend>Plan</legend><label><input type="radio" name="plan" value="a" required> Basic</label><label><input type="radio" name="plan" value="b"> Pro</label></fieldset>
    <label><input type="checkbox" name="terms" required> I agree to the terms</label>
    <label for="s">Search</label><input id="s" name="q" type="search" required>
  </form>`;

function setup() {
  document.body.innerHTML = FORM;
  const scanner = new FieldScanner(document, { checkLayout: false });
  const engine = new FillEngine(scanner);
  const fields = scanner.scan();
  const byName = (n: string) => document.querySelector(`[name=${n}]`) as HTMLInputElement;
  const id = (n: string): string => {
    const f = fields.find((x) => x.name === n);
    if (!f) throw new Error(`no field ${n}`);
    return f.id;
  };
  const types: Record<string, FieldType> = {
    fullname: 'fullName',
    email: 'email',
    mobile: 'phone',
    age: 'age',
    country: 'country',
    plan: 'unknown',
    terms: 'unknown',
  };
  const run = (qa: FillRequest['qa'], names: string[]) =>
    engine.fill({
      requestId: 'r',
      seed: 1,
      identity,
      opts,
      qa,
      items: names.map((n) => ({ id: id(n), type: types[n] ?? 'unknown', explicit: true })),
    });
  return { engine, fields, byName, run, id };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('filling with QA test data', () => {
  it('invalid: puts in values the page should refuse, and does not judge them by the browser rules', () => {
    const { run, byName } = setup();
    const res = run('invalid', ['fullname', 'email', 'mobile', 'age', 'country', 'plan', 'terms']);
    expect(res.filter((r) => r.status === 'filled')).toHaveLength(6);
    expect(byName('email').value).not.toMatch(/^[^@]+@[^@]+\.[a-z]+$/i);
    expect(byName('mobile').value).toMatch(/^(abc123|12345|\+\+\+)$/);
    expect(byName('age').value).toBe('17');
    expect((byName('country') as unknown as HTMLSelectElement).value).toBe(''); // back to the empty option
    // radio groups have no invalid choice: left alone, with a reason
    expect(res.find((r) => r.reason === 'A group of radio buttons has no invalid choice')).toBeDefined();
    expect(byName('terms').checked).toBe(false);
  });

  it('max and over use the field limits', () => {
    const { run, byName } = setup();
    run('max', ['fullname', 'mobile', 'age']);
    expect(byName('fullname').value).toHaveLength(12);
    expect(byName('mobile').value).toMatch(/^\d{10}$/);
    expect(byName('age').value).toBe('60');
    run('over', ['fullname', 'mobile', 'age']);
    expect(byName('fullname').value).toHaveLength(13);
    expect(byName('mobile').value).toMatch(/^\d{11}$/);
    expect(byName('age').value).toBe('61');
  });

  it('edge modes pick the last option of a dropdown and radio group', () => {
    const { run, byName } = setup();
    run('max', ['country', 'plan']);
    expect((byName('country') as unknown as HTMLSelectElement).value).toBe('Japan');
    expect((document.querySelector('[name=plan][value=b]') as HTMLInputElement).checked).toBe(true);
  });

  it('is undone like any other fill', () => {
    const { run, engine, byName } = setup();
    byName('fullname').value = 'Original';
    run('special', ['fullname', 'email']);
    expect(byName('fullname').value).toContain("O'Brien");
    expect(engine.undoLast()).toBe(2);
    expect(byName('fullname').value).toBe('Original');
    expect(byName('email').value).toBe('');
  });

  it('says why a field could not be tested', () => {
    const { run } = setup();
    const res = run('over', ['email']);
    expect(res[0]).toMatchObject({ status: 'skipped', reason: 'This field has no maximum length to go past' });
  });
});

describe('clearing fields', () => {
  it('empties text, dropdown, radio and checkbox fields, and Undo brings everything back', () => {
    const { run, engine, byName } = setup();
    run(undefined, ['fullname', 'email', 'country']);
    (document.querySelector('[name=plan][value=b]') as HTMLInputElement).click();
    byName('terms').click();
    expect(byName('fullname').value).not.toBe('');
    const before = {
      name: byName('fullname').value,
      email: byName('email').value,
      country: (byName('country') as unknown as HTMLSelectElement).value,
    };
    const res = run('clear', ['fullname', 'email', 'country', 'plan', 'terms']);
    expect(res.every((r) => r.status === 'filled')).toBe(true);
    expect(byName('fullname').value).toBe('');
    expect(byName('email').value).toBe('');
    expect((byName('country') as unknown as HTMLSelectElement).value).toBe('');
    expect(document.querySelector<HTMLInputElement>('[name=plan]:checked')).toBeNull();
    expect(byName('terms').checked).toBe(false);

    expect(engine.undoLast()).toBe(5);
    expect(byName('fullname').value).toBe(before.name);
    expect(byName('email').value).toBe(before.email);
    expect((byName('country') as unknown as HTMLSelectElement).value).toBe(before.country);
    expect(document.querySelector<HTMLInputElement>('[name=plan]:checked')?.value).toBe('b');
    expect(byName('terms').checked).toBe(true);
  });

  it('reports fields that were already empty instead of claiming to have cleared them', () => {
    const { run } = setup();
    const res = run('clear', ['fullname', 'plan']);
    expect(res.map((r) => [r.status, r.reason])).toEqual([
      ['skipped', 'Already empty'],
      ['skipped', 'Already empty'],
    ]);
  });
});

describe('required fields only', () => {
  it('finds exactly the fields the page marks as required, but not search boxes', () => {
    document.body.innerHTML =
      FORM + '<label for="pw">Password</label><input id="pw" name="pw" type="password" required>';
    const scanner = new FieldScanner(document, { checkLayout: false });
    const fields: TrackedField[] = scanner.scan().map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
    const names = [...requiredKeys(fields)].map((k) => fields.find((f) => f.key === k)?.field.name).sort();
    expect(names).toEqual(['country', 'email', 'fullname', 'plan', 'pw', 'terms']);
  });
});
