import { afterEach, describe, expect, it, vi } from 'vitest';
import { FillEngine } from '../../src/core/fill';
import {
  DEFAULT_PASSWORD_RULES,
  detectDateFormat,
  detectTimeFormat,
  formatTime,
  parseTimeInput,
  formatDate,
  generateIdentity,
  localIsoDate,
  parseDateInput,
  produceValue,
  Rng,
  validateCustomValue,
  type DateFormat,
  type GeneratorOptions,
} from '../../src/core/generators';
import { FieldScanner } from '../../src/core/scanner';
import type { FieldType } from '../../src/core/types';

Element.prototype.scrollIntoView = vi.fn();

const NOW = new Date(2026, 9, 11, 14, 35).getTime(); // 11 Oct 2026, 14:35 local time
type Loc = GeneratorOptions['locale'];
const opts = (locale: Loc = 'IN'): GeneratorOptions => ({
  locale,
  emailDomains: ['example.com'],
  password: DEFAULT_PASSWORD_RULES,
  now: NOW,
  fillUnknown: true,
});
const ctx = (locale: Loc = 'IN') => ({
  identity: generateIdentity(new Rng(3), opts(locale)),
  rng: new Rng(9),
  opts: opts(locale),
});
const run = (
  type: FieldType,
  inputType: string,
  constraints = {},
  custom?: string[],
  dateFormat?: DateFormat,
  locale: Loc = 'IN',
) => produceValue({ type, inputType, constraints, ...(dateFormat ? { dateFormat } : {}) }, ctx(locale), custom);

afterEach(() => {
  document.body.innerHTML = '';
});

describe('parsing and formatting dates', () => {
  it('reads ISO, day-first and month-first dates, with / - or . separators', () => {
    expect(parseDateInput('1994-07-21', 'IN')).toBe('1994-07-21');
    expect(parseDateInput('21/07/1994', 'IN')).toBe('1994-07-21');
    expect(parseDateInput('21-7-1994', 'GB')).toBe('1994-07-21');
    expect(parseDateInput('21.07.1994', 'AU')).toBe('1994-07-21');
    expect(parseDateInput('07/21/1994', 'US')).toBe('1994-07-21');
    expect(parseDateInput('03/04/2001', 'IN')).toBe('2001-04-03');
    expect(parseDateInput('03/04/2001', 'US')).toBe('2001-03-04');
  });

  it('rejects things that are not real dates', () => {
    for (const bad of ['31/02/2000', '20/26/1011', '1994-13-01', 'yesterday', '', '21/07/94']) {
      expect(parseDateInput(bad, 'IN'), bad).toBeNull();
    }
  });

  it('writes a date in the requested order and separator', () => {
    expect(formatDate('1994-07-21', { order: 'DMY', sep: '/' })).toBe('21/07/1994');
    expect(formatDate('1994-07-21', { order: 'MDY', sep: '-' })).toBe('07-21-1994');
    expect(formatDate('1994-07-21', { order: 'YMD', sep: '.' })).toBe('1994.07.21');
  });

  it('works out the format a field asks for from its hints and pattern', () => {
    expect(detectDateFormat(['DD/MM/YYYY'])).toEqual({ order: 'DMY', sep: '/' });
    expect(detectDateFormat(['Enter a valid date in DD/MM/YYYY format.'])).toEqual({ order: 'DMY', sep: '/' });
    expect(detectDateFormat([undefined, 'mm-dd-yyyy'])).toEqual({ order: 'MDY', sep: '-' });
    expect(detectDateFormat(['YYYY.MM.DD'])).toEqual({ order: 'YMD', sep: '.' });
    expect(detectDateFormat(['dd / mm / yyyy'])).toEqual({ order: 'DMY', sep: '/' });
    expect(detectDateFormat(['Day/Month/Year'])).toEqual({ order: 'DMY', sep: '/' });
    expect(detectDateFormat(['Date'], String.raw`\d{4}-\d{2}-\d{2}`)).toEqual({ order: 'YMD', sep: '-' });
    expect(detectDateFormat(['Card expiry MM/YY'])).toBeNull();
    expect(detectDateFormat(['Date of birth'])).toBeNull();
  });

  it('validates a typed date for the country setting, with a message that says how', () => {
    const v = (value: string, locale: 'IN' | 'US' = 'IN') =>
      validateCustomValue('dob', value, { locale, password: DEFAULT_PASSWORD_RULES, now: NOW });
    expect(v('21/07/1994').valid).toBe(true);
    expect(v('07/21/1994', 'US').valid).toBe(true);
    expect(v('1994-07-21').valid).toBe(true);
    expect(v('07/21/1994', 'IN')).toMatchObject({ valid: false, message: expect.stringContaining('day first') });
    expect(v('2090-01-01')).toMatchObject({ valid: false });
    const later = validateCustomValue('currentDate', '21/07/2030', {
      locale: 'IN',
      password: DEFAULT_PASSWORD_RULES,
      now: NOW,
    });
    expect(later.valid).toBe(true); // a "current date" value has no age limit
  });
});

describe('saved dates ("my values")', () => {
  it('a date typed as DD/MM/YYYY fills a date picker as ISO', () => {
    expect(run('dob', 'date', {}, ['21/07/1994'])).toEqual({ ok: true, value: '1994-07-21' });
  });

  it('is rewritten to the format a text field asks for', () => {
    expect(run('dob', 'text', {}, ['21/07/1994'], { order: 'MDY', sep: '/' })).toEqual({
      ok: true,
      value: '07/21/1994',
    });
    expect(run('dob', 'text', {}, ['21/07/1994'], { order: 'YMD', sep: '-' })).toEqual({
      ok: true,
      value: '1994-07-21',
    });
    expect(run('dob', 'text', {}, ['1994-07-21'], { order: 'DMY', sep: '.' })).toEqual({
      ok: true,
      value: '21.07.1994',
    });
  });

  it('uses the country default when the field does not say', () => {
    expect(run('dob', 'text', {}, ['1994-07-21'])).toEqual({ ok: true, value: '21/07/1994' });
    expect(run('dob', 'text', {}, ['1994-07-21'], undefined, 'US')).toEqual({ ok: true, value: '07/21/1994' });
  });

  it('falls back to another written form when the first does not fit the pattern or length', () => {
    expect(run('dob', 'text', { maxLength: 10, pattern: String.raw`\d{4}-\d{2}-\d{2}` }, ['21/07/1994'])).toEqual({
      ok: true,
      value: '1994-07-21',
    });
  });

  it('respects a date picker min and max, and explains when the saved date is outside them', () => {
    expect(run('dob', 'date', { max: '1990-01-01' }, ['21/07/1994'])).toMatchObject({ ok: false });
    expect(run('dob', 'date', { max: '1990-01-01' }, ['21/07/1994', '05/05/1985'])).toEqual({
      ok: true,
      value: '1985-05-05',
    });
  });

  it('works for month and datetime-local inputs too', () => {
    expect(run('dob', 'month', {}, ['21/07/1994'])).toEqual({ ok: true, value: '1994-07' });
    expect(run('dob', 'datetime-local', {}, ['21/07/1994'])).toEqual({ ok: true, value: '1994-07-21T09:00' });
  });
});

describe('current date', () => {
  it('fills today in the field own format', () => {
    expect(localIsoDate(NOW)).toBe('2026-10-11');
    expect(run('currentDate', 'date')).toEqual({ ok: true, value: '2026-10-11' });
    expect(run('currentDate', 'text', {}, undefined, { order: 'DMY', sep: '/' })).toEqual({
      ok: true,
      value: '11/10/2026',
    });
    expect(run('currentDate', 'text', {}, undefined, { order: 'MDY', sep: '-' })).toEqual({
      ok: true,
      value: '10-11-2026',
    });
    expect(run('currentDate', 'text')).toEqual({ ok: true, value: '11/10/2026' });
    expect(run('currentDate', 'text', {}, undefined, undefined, 'US')).toEqual({ ok: true, value: '10/11/2026' });
  });

  it('fills the current time and month for those inputs', () => {
    expect(run('currentDate', 'time')).toEqual({ ok: true, value: '14:35' });
    expect(run('currentDate', 'month')).toEqual({ ok: true, value: '2026-10' });
    expect(run('currentDate', 'datetime-local')).toEqual({ ok: true, value: '2026-10-11T14:35' });
  });

  it('skips with a reason when today is outside the allowed range', () => {
    expect(run('currentDate', 'date', { max: '2026-10-01' })).toEqual({
      ok: false,
      reason: "Today's date is outside this field's allowed range",
    });
    expect(run('currentDate', 'date', { min: '2026-10-11', max: '2026-10-11' })).toMatchObject({ ok: true });
  });

  it('is not put into a number field', () => {
    expect(run('currentDate', 'number')).toMatchObject({ ok: false });
  });
});

describe('scanning and filling date fields', () => {
  function fillFirst(html: string, custom?: string[], type?: FieldType) {
    document.body.innerHTML = html;
    const scanner = new FieldScanner(document, { checkLayout: false });
    const f = scanner.scan()[0]!;
    const results = new FillEngine(scanner).fill({
      requestId: 'r',
      seed: 1,
      identity: generateIdentity(new Rng(1), opts()),
      opts: opts(),
      items: [{ id: f.id, type: type ?? f.detection.type, explicit: true, ...(custom ? { custom } : {}) }],
    });
    return { field: f, results, value: (document.querySelector('input') as HTMLInputElement).value };
  }

  it('recognises "Date of Receipt" as the current date, and reads the format from the nearby hint', () => {
    const { field, results, value } = fillFirst(`
      <label for="r">(d) Date of Receipt *</label>
      <input id="r" type="text" aria-describedby="h" />
      <span id="h">Enter a valid date in DD/MM/YYYY format.</span>`);
    expect(field.detection.type).toBe('currentDate');
    expect(field.dateFormat).toEqual({ order: 'DMY', sep: '/' });
    expect(results[0]).toMatchObject({ status: 'filled' });
    expect(value).toBe('11/10/2026');
  });

  it('treats a text field with a DD/MM/YYYY placeholder and no other clue as a date to review', () => {
    const { field } = fillFirst(
      `<label for="x">Effective</label><input id="x" type="text" placeholder="DD/MM/YYYY" />`,
    );
    expect(field.detection).toMatchObject({ type: 'currentDate', needsReview: true });
    expect(field.dateFormat).toEqual({ order: 'DMY', sep: '/' });
  });

  it('does not invent a date format for an ordinary text field', () => {
    document.body.innerHTML = `<label for="n">Full name</label><input id="n" type="text" placeholder="Jane Doe" />`;
    const [f] = new FieldScanner(document, { checkLayout: false }).scan();
    expect(f?.dateFormat).toBeUndefined();
  });

  it('keeps a date of birth a date of birth', () => {
    const { field } = fillFirst(
      `<label for="b">Date of birth</label><input id="b" type="text" placeholder="DD/MM/YYYY" />`,
    );
    expect(field.detection.type).toBe('dob');
    expect(field.dateFormat).toEqual({ order: 'DMY', sep: '/' });
  });

  it('fills a saved birth date in the format the field asks for', () => {
    const { results, value } = fillFirst(
      `<label for="b">Date of birth</label><input id="b" type="text" placeholder="MM/DD/YYYY" />`,
      ['21/07/1994'],
      'dob',
    );
    expect(results[0]).toMatchObject({ status: 'filled' });
    expect(value).toBe('07/21/1994');
  });
});

describe('times', () => {
  it('reads and writes times in 24-hour and 12-hour form', () => {
    expect(parseTimeInput('14:30')).toBe('14:30');
    expect(parseTimeInput('2:30 pm')).toBe('14:30');
    expect(parseTimeInput('02.30 PM')).toBe('14:30');
    expect(parseTimeInput('12:05 AM')).toBe('00:05');
    expect(parseTimeInput('12:05 pm')).toBe('12:05');
    expect(parseTimeInput('9:05:59')).toBe('09:05');
    for (const bad of ['24:00', '13:61', '0:30 pm', '13:00 pm', 'noon', '', '930']) {
      expect(parseTimeInput(bad), bad).toBeNull();
    }
    expect(formatTime('14:30', { hour12: false })).toBe('14:30');
    expect(formatTime('14:30', { hour12: true })).toBe('02:30 PM');
    expect(formatTime('00:05', { hour12: true })).toBe('12:05 AM');
    expect(formatTime('12:00', { hour12: true })).toBe('12:00 PM');
  });

  it('works out the time form a field asks for', () => {
    expect(detectTimeFormat(['HH:MM'])).toEqual({ hour12: false });
    expect(detectTimeFormat(['hh:mm AM/PM'])).toEqual({ hour12: true });
    expect(detectTimeFormat(['e.g. 09:30 AM'])).toEqual({ hour12: true });
    expect(detectTimeFormat(['e.g. 18:45'])).toBeNull();
    expect(detectTimeFormat(['Full name'])).toBeNull();
  });

  it('validates a typed time with a message that says how', () => {
    const v = (value: string) =>
      validateCustomValue('randomTime', value, { locale: 'IN', password: DEFAULT_PASSWORD_RULES, now: NOW });
    expect(v('2:30 PM').valid).toBe(true);
    expect(v('25:00')).toMatchObject({ valid: false, message: expect.stringContaining('14:30') });
  });

  it('fills the current time for time and datetime-local inputs, and in the form a text field asks for', () => {
    expect(run('currentTime', 'time')).toEqual({ ok: true, value: '14:35' });
    expect(run('currentTime', 'datetime-local')).toEqual({ ok: true, value: '2026-10-11T14:35' });
    expect(run('currentTime', 'text')).toEqual({ ok: true, value: '14:35' });
    expect(run('currentTime', 'text', {}, undefined, undefined, 'IN')).toEqual({ ok: true, value: '14:35' });
    expect(run('currentTime', 'date')).toMatchObject({ ok: false });
    expect(run('currentTime', 'time', { max: '10:00' })).toEqual({
      ok: false,
      reason: "The current time is outside this field's allowed range",
    });
  });

  it('fills a random time inside the field limits, on the step', () => {
    for (let i = 0; i < 50; i++) {
      const r = produceValue(
        { type: 'randomTime', inputType: 'time', constraints: { min: '10:00', max: '10:30', step: '900' } },
        { ...ctx(), rng: new Rng(i) },
      );
      expect(r.ok && ['10:00', '10:15', '10:30'].includes(r.value), JSON.stringify(r)).toBe(true);
    }
    const dt = run('randomTime', 'datetime-local');
    expect(dt.ok && /^2026-10-11T\d{2}:\d{2}$/.test(dt.value)).toBe(true);
    const text = run('randomTime', 'text');
    expect(text.ok && /^\d{2}:\d{2}$/.test(text.value)).toBe(true);
  });

  it('writes a saved time in the field own form (12-hour or 24-hour)', () => {
    const twelve = produceValue(
      { type: 'randomTime', inputType: 'text', constraints: {}, timeFormat: { hour12: true } },
      ctx(),
      ['14:30'],
    );
    expect(twelve).toEqual({ ok: true, value: '02:30 PM' });
    const twentyFour = produceValue(
      { type: 'randomTime', inputType: 'text', constraints: {}, timeFormat: { hour12: false } },
      ctx(),
      ['2:30 pm'],
    );
    expect(twentyFour).toEqual({ ok: true, value: '14:30' });
    expect(run('randomTime', 'time', {}, ['2:30 pm'])).toEqual({ ok: true, value: '14:30' });
  });

  it('recognises time fields and reads their form when scanning', () => {
    document.body.innerHTML = `
      <label for="a">Current time</label><input id="a" type="text" />
      <label for="b">Appointment time</label><input id="b" type="text" placeholder="hh:mm AM/PM" />
      <label for="c">Slot</label><input id="c" type="text" placeholder="HH:MM" />`;
    const [a, b, c] = new FieldScanner(document, { checkLayout: false }).scan();
    expect(a?.detection.type).toBe('currentTime');
    expect(b?.detection.type).toBe('randomTime');
    expect(b?.timeFormat).toEqual({ hour12: true });
    expect(c?.detection).toMatchObject({ type: 'randomTime', needsReview: true });
    expect(c?.timeFormat).toEqual({ hour12: false });
  });
});
