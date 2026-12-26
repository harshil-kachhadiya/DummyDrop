import { afterEach, describe, expect, it } from 'vitest';
import { FillEngine } from '../../src/core/fill';
import { pickOption, pickRadio } from '../../src/core/fill/choices';
import {
  DEFAULT_GENERATOR_OPTIONS,
  generateIdentity,
  produceValue,
  Rng,
  stateCode,
  type FieldSpec,
  type GeneratorOptions,
  type LocaleId,
} from '../../src/core/generators';
import { FieldScanner } from '../../src/core/scanner';
import type { FieldOption } from '../../src/core/scanner/types';

// Values that agree with each other and with a field's own limits: every case here was once filled wrongly or skipped.

const NOW = Date.UTC(2026, 9, 14, 6, 0, 0);
const opts = (locale: LocaleId = 'IN'): GeneratorOptions => ({ ...DEFAULT_GENERATOR_OPTIONS, now: NOW, locale });
const person = (seed: number, locale?: LocaleId) => generateIdentity(new Rng(seed), opts(locale));
const make = (spec: Partial<FieldSpec>, seed = 1, locale?: LocaleId, custom?: string[]) =>
  produceValue(
    { type: 'unknown', inputType: 'text', constraints: {}, ...spec },
    { identity: person(seed, locale), rng: new Rng(seed * 7), opts: opts(locale) },
    custom,
  );
const value = (...a: Parameters<typeof make>): string => {
  const r = make(...a);
  if (!r.ok) throw new Error(`${JSON.stringify(a[0])}: ${r.reason}`);
  return r.value;
};
const seeds = Array.from({ length: 40 }, (_, i) => i + 1);

afterEach(() => {
  document.body.innerHTML = '';
});

/** Fill a whole page the way "Fill all" does. */
function fillPage(html: string, seed = 1, locale?: LocaleId) {
  document.body.innerHTML = html;
  const scanner = new FieldScanner(document, { checkLayout: false });
  const fields = scanner.scan();
  const identity = person(seed, locale);
  const items = fields.map((f) => ({ id: f.id, type: f.detection.type }));
  const results = new FillEngine(scanner).fill({ requestId: 'r', seed, identity, opts: opts(locale), items });
  const get = (id: string): string => (document.getElementById(id) as HTMLInputElement).value;
  return { fields, results, identity, get };
}

describe('number boxes', () => {
  it('fill what the field allows when the usual value does not fit', () => {
    const cases: [Partial<FieldSpec>, number, number][] = [
      [{ type: 'quantity', constraints: { min: '3', max: '9', step: '3' } }, 3, 9],
      [{ type: 'quantity', constraints: { min: '10' } }, 10, 19],
      [{ type: 'marks', constraints: { max: '50' } }, 35, 50],
      [{ type: 'salary', constraints: { min: '0', max: '100000' } }, 0, 100_000],
      [{ type: 'rating', constraints: { max: '2' } }, 1, 2],
      [{ type: 'percentage', constraints: { max: '5' } }, 1, 5],
      [{ type: 'unknown', constraints: { max: '0' } }, -99, 0],
      [{ type: 'unknown', constraints: { min: '0.5', step: '1' } }, 0.5, 100],
      [{ type: 'unknown', constraints: { step: '0' } }, 1, 100],
      [{ type: 'unknown', constraints: { min: '1000', max: '5000', step: '1000' } }, 1000, 5000],
    ];
    for (const [spec, lo, hi] of cases) {
      for (const seed of seeds) {
        const n = Number(value({ inputType: 'number', ...spec }, seed));
        expect(n, JSON.stringify(spec)).toBeGreaterThanOrEqual(lo);
        expect(n, JSON.stringify(spec)).toBeLessThanOrEqual(hi);
      }
    }
    expect(Number(value({ inputType: 'number', constraints: { min: '0.5' } })) % 1).toBe(0.5);
  });

  it('never call more than 100 a percentage, or go below nothing for a salary', () => {
    expect(make({ inputType: 'number', type: 'percentage', constraints: { min: '101' } }).ok).toBe(false);
    for (const seed of seeds) {
      expect(
        Number(value({ inputType: 'number', type: 'salary', constraints: { max: '100000' } }, seed)),
      ).toBeGreaterThan(0);
    }
  });

  it('give the age that goes with the date of birth', () => {
    for (const seed of seeds) {
      const v = value({ inputType: 'number', type: 'age', constraints: { min: '18' } }, seed);
      expect(v).toBe(String(person(seed).age));
    }
  });

  it('hold the numeric IDs', () => {
    for (const type of ['whatsapp', 'altPhone', 'uan', 'pnr', 'imei', 'micr', 'utr', 'esic', 'abha', 'ssn'] as const) {
      expect(value({ inputType: 'number', type }), type).toMatch(/^\d+$/);
    }
  });
});

describe('date and time pickers', () => {
  const day = (offset: number): string => new Date(NOW + offset * 86_400_000).toISOString().slice(0, 10);

  it('move to the side the field allows', () => {
    const cases: Partial<FieldSpec>[] = [
      { type: 'unknown', constraints: { max: day(0) } },
      { type: 'futureDate', constraints: { max: day(4) } },
      { type: 'pastDate', constraints: { min: day(-10) } },
      { type: 'dob', constraints: { min: '2015-01-01' } },
      { type: 'appointmentDate', constraints: { min: day(70) } },
      { type: 'unknown', constraints: { min: day(-2), step: '7' } },
    ];
    for (const spec of cases) {
      const { min, max, step } = spec.constraints!;
      for (const seed of seeds) {
        const v = value({ inputType: 'date', ...spec }, seed);
        if (min) expect(v >= min, `${v} >= ${min}`).toBe(true);
        if (max) expect(v <= max, `${v} <= ${max}`).toBe(true);
        if (step) expect(((Date.parse(v) - Date.parse(min!)) / 86_400_000) % Number(step)).toBe(0);
      }
    }
  });

  it('never put a birth date in the future', () => {
    for (const seed of seeds) {
      const v = value({ inputType: 'date', type: 'dob', constraints: { min: '2026-01-01' } }, seed);
      expect(v <= day(0), v).toBe(true);
    }
  });

  it('keep to the step of a date and time', () => {
    for (const seed of seeds) {
      const v = value({ inputType: 'datetime-local', constraints: { min: '2026-10-12T09:30', step: '3600' } }, seed);
      expect(v.slice(14)).toBe('30');
    }
  });

  it('fill a time before opening hours, and one that runs past midnight', () => {
    for (const seed of seeds) {
      expect(value({ inputType: 'time', constraints: { max: '08:00' } }, seed) <= '08:00').toBe(true);
      expect(value({ inputType: 'time', constraints: { min: '22:00', max: '06:00' } }, seed) >= '22:00').toBe(true);
    }
  });

  it('fill a month and a week', () => {
    for (const seed of seeds) {
      expect(value({ inputType: 'month', type: 'dob' }, seed)).toBe(person(seed).dobISO.slice(0, 7));
      expect(value({ inputType: 'month', constraints: { max: '2026-10' } }, seed) <= '2026-10').toBe(true);
      expect(value({ inputType: 'week' }, seed)).toMatch(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/);
      const w = value({ inputType: 'week', constraints: { min: '2026-W50', max: '2027-W02' } }, seed);
      expect(w >= '2026-W50' && w <= '2027-W02', w).toBe(true);
    }
    expect(value({ inputType: 'week', type: 'dob' }, 1, 'IN', ['2026-01-01'])).toBe('2026-W01');
    expect(value({ inputType: 'week', type: 'dob' }, 1, 'IN', ['2027-01-01'])).toBe('2026-W53');
  });
});

describe('a date split over several controls', () => {
  const numbers = (from: number, to: number): string =>
    Array.from({ length: to - from + 1 }, (_, i) => `<option>${from + i}</option>`).join('');
  const months = 'January February March April May June July August September October November December'
    .split(' ')
    .map((m, i) => `<option value="${i + 1}">${m}</option>`)
    .join('');

  it('is the birth date of the generated person, in dropdowns', () => {
    const row = `
      <select id="d" name="day"><option value="0">Day</option>${numbers(1, 31)}</select>
      <select id="m" name="month"><option value="0">Month</option>${months}</select>
      <select id="y" name="year"><option value="0">Year</option>${numbers(1950, 2026)}</select>`;
    for (const html of [`<fieldset><legend>Date of birth</legend>${row}</fieldset>`, row]) {
      for (const seed of seeds.slice(0, 10)) {
        const { get, identity } = fillPage(html, seed);
        expect([Number(get('y')), Number(get('m')), Number(get('d'))]).toEqual(identity.dobISO.split('-').map(Number));
      }
    }
  });

  it('is the birth date in text and number boxes', () => {
    const { get, identity, results } = fillPage(`
      <label for="d">Birth day</label><input id="d" name="birth_day" maxlength="2">
      <label for="m">Birth month</label><input id="m" name="birth_month" maxlength="2">
      <label for="y">Birth year</label><input id="y" name="birth_year" type="number" min="1900" max="2026">`);
    expect(results.every((r) => r.status === 'filled')).toBe(true);
    expect(`${get('y')}-${get('m')}-${get('d')}`).toBe(identity.dobISO);
  });

  it('is the card expiry in separate boxes, and in the length the field shows', () => {
    const { get, identity } = fillPage(`
      <input id="m" name="exp_month" placeholder="MM"><input id="y" name="exp_year" placeholder="YYYY">
      <label for="e">Expiry</label><input id="e" placeholder="MM/YYYY">
      <label for="s">Expiry</label><input id="s" placeholder="MM/YY">`);
    const mm = String(identity.expiry.month).padStart(2, '0');
    expect(get('m')).toBe(mm);
    expect(get('y')).toBe(String(identity.expiry.year));
    expect(get('e')).toBe(`${mm}/${identity.expiry.year}`);
    expect(get('s')).toBe(`${mm}/${identity.expiry.year % 100}`);
  });

  it('takes the pieces of a saved date', () => {
    const spec = { type: 'dob', part: 'month' } as const;
    expect(value({ ...spec, constraints: { maxLength: 2 } }, 1, 'IN', ['21/07/1994'])).toBe('07');
    expect(value({ ...spec, inputType: 'number' }, 1, 'IN', ['21/07/1994'])).toBe('07');
  });

  it('leaves a lone year field alone', () => {
    const { fields } = fillPage('<label for="y">Model year</label><input id="y">');
    expect(fields[0]).not.toHaveProperty('part');
  });
});

describe('values that must be the same in two fields', () => {
  const pair = (a: string, b: string): string =>
    `<label for="a">Password</label><input id="a" name="password" type="password" ${a}>
     <label for="b">Confirm password</label><input id="b" name="confirm" type="password" ${b}>`;

  it('gives a password and its confirmation the same text, whichever box has the rules', () => {
    const rules: [string, string][] = [
      ['pattern="[A-Za-z0-9]{8,16}"', 'pattern="[A-Za-z0-9]{8,16}"'],
      ['pattern="[A-Za-z0-9]{8,16}"', ''],
      ['maxlength="12"', ''],
      ['', 'maxlength="10"'],
      ['minlength="16"', 'maxlength="20"'],
      ['pattern="(?=.*\\d)(?=.*[a-z])(?=.*[A-Z]).{8,}"', 'maxlength="12"'],
    ];
    for (const [a, b] of rules) {
      for (const seed of seeds.slice(0, 8)) {
        const { get } = fillPage(pair(a, b), seed);
        expect(get('a'), a + b).not.toBe('');
        expect(get('b'), a + b).toBe(get('a'));
      }
    }
  });

  it('gives an account number and its confirmation the same digits', () => {
    const { get } = fillPage(`<label for="a">Account number</label><input id="a">
      <label for="b">Confirm account number</label><input id="b">`);
    expect(get('a')).toMatch(/^\d{11,16}$/);
    expect(get('b')).toBe(get('a'));
  });

  it('gives the title and gender of one person, in dropdowns and radio buttons', () => {
    const html = `
      <label for="t">Title</label><select id="t"><option value="">-</option><option>Mr</option><option>Ms</option></select>
      <label for="g">Gender</label><select id="g"><option value="">Select</option>
        <option value="M">Male</option><option value="F">Female</option></select>
      <label><input type="radio" name="sex" value="m"> Male</label>
      <label><input type="radio" name="sex" value="f"> Female</label>`;
    for (const seed of seeds.slice(0, 12)) {
      const { get, identity } = fillPage(html, seed);
      const male = identity.values.gender === 'Male';
      expect(get('t')).toBe(male ? 'Mr' : 'Ms');
      expect(get('g')).toBe(male ? 'M' : 'F');
      expect(document.querySelector<HTMLInputElement>('[name=sex]:checked')!.value).toBe(male ? 'm' : 'f');
    }
  });
});

describe('dropdown choices', () => {
  const list = (...labels: string[]): FieldOption[] => labels.map((l) => ({ value: l, label: l }));
  const picked = (options: FieldOption[], type: Parameters<typeof pickOption>[1], seed: number, locale: LocaleId) => {
    const r = pickOption(options, type, person(seed, locale), new Rng(seed));
    return 'index' in r ? options[r.index]!.label : r.reason;
  };

  it('picks the right country, dialling code and state', () => {
    const india = list('British Indian Ocean Territory (+246)', 'India (+91)');
    const us = list('United States Minor Outlying Islands', 'United States of America');
    const states = list('AL', 'GA', 'MA', 'CA', 'NY', 'TX', 'FL', 'IL', 'WA', 'CO');
    for (const seed of seeds) {
      expect(picked(india, 'country', seed, 'IN')).toBe('India (+91)');
      expect(picked(us, 'country', seed, 'US')).toBe('United States of America');
      expect(picked(list('+1', '+44', '+61', '+91'), 'phone', seed, 'IN')).toBe('+91');
      expect(picked(states, 'state', seed, 'US')).toBe(stateCode(person(seed, 'US').values.state));
    }
  });

  it('knows a code for every state a person can live in, except the parts of the UK', () => {
    for (const locale of ['IN', 'US', 'CA', 'AU'] as const) {
      for (const seed of seeds) expect(stateCode(person(seed, locale).values.state)).toMatch(/^[A-Z]{2,3}$/);
    }
  });

  it('picks the age group the person is in', () => {
    for (const seed of seeds) {
      const group = picked(list('18-24', '25-34', '35-44', '45-60'), 'age', seed, 'IN');
      const [lo, hi] = group.split('-').map(Number);
      expect(person(seed).age).toBeGreaterThanOrEqual(lo!);
      expect(person(seed).age).toBeLessThanOrEqual(hi!);
    }
  });

  it('still finds part of a word for a value you saved', () => {
    expect(pickOption(list('Red', 'Navy-blueish'), 'unknown', person(1), new Rng(1), ['blue'])).toEqual({ index: 1 });
    expect(pickRadio(list('Yes', 'No'), new Rng(1), ['no'])).toEqual({ index: 1 });
  });
});

describe('text fields', () => {
  it('writes state and country codes in very short fields, never half a word', () => {
    for (const seed of seeds.slice(0, 10)) {
      expect(value({ type: 'state', constraints: { maxLength: 2 } }, seed, 'US')).toMatch(/^[A-Z]{2}$/);
      expect(value({ type: 'country', constraints: { maxLength: 2 } }, seed, 'US')).toBe('US');
      expect(value({ type: 'country', constraints: { maxLength: 3 } }, seed, 'US')).toBe('USA');
    }
  });

  it('gives a grade on the scale the field names', () => {
    const { get } = fillPage(`<label for="c">CGPA</label><input id="c">
      <label for="n">CGPA</label><input id="n" type="number" max="10" step="0.1">`);
    for (const id of ['c', 'n']) {
      expect(Number(get(id))).toBeGreaterThanOrEqual(5.9);
      expect(Number(get(id))).toBeLessThanOrEqual(9.6);
    }
  });

  it('is not frozen by a pattern that repeats inside a repeat', () => {
    const started = Date.now();
    for (const type of ['longText', 'unknown'] as const) {
      expect(value({ type, constraints: { pattern: '([A-Za-z]+\\s?)+' } })).toMatch(/^[A-Za-z ]+$/);
    }
    make({ type: 'company', constraints: { pattern: '([a-z]+)+' } }, 1, 'IN', [
      'a saved value with a full stop at the end of it.',
    ]);
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('meets a pattern in a field with a long minimum length', () => {
    expect(value({ constraints: { pattern: '[0-9]+', minLength: 16 } })).toMatch(/^\d{16,}$/);
  });
});

describe('a page is never submitted by a fill', () => {
  it('not even from a form inside a shadow root', () => {
    document.body.innerHTML = '<div id="host"></div>';
    const root = document.getElementById('host')!.attachShadow({ mode: 'open' });
    root.innerHTML = '<form><label for="e">Email</label><input id="e" type="email"></form>';
    const form = root.querySelector('form')!;
    let submitted = 0;
    form.addEventListener('submit', () => submitted++);
    root
      .querySelector('input')!
      .addEventListener('change', () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const scanner = new FieldScanner(document, { checkLayout: false });
    const items = scanner.scan().map((f) => ({ id: f.id, type: f.detection.type }));
    const [r] = new FillEngine(scanner).fill({ requestId: 'r', seed: 1, identity: person(1), opts: opts(), items });
    expect(r!.status).toBe('filled');
    expect(submitted).toBe(0);
  });
});

describe('undo', () => {
  it('leaves a dropdown with nothing selected as it was', () => {
    document.body.innerHTML = '<label for="c">City</label><select id="c"><option>Pune</option></select>';
    const el = document.getElementById('c') as HTMLSelectElement;
    el.selectedIndex = -1;
    const scanner = new FieldScanner(document, { checkLayout: false });
    const items = scanner.scan().map((f) => ({ id: f.id, type: f.detection.type }));
    const engine = new FillEngine(scanner);
    engine.fill({ requestId: 'r', seed: 1, identity: person(1), opts: opts(), items });
    expect(el.selectedIndex).toBe(0);
    engine.undoLast();
    expect(el.selectedIndex).toBe(-1);
  });
});
