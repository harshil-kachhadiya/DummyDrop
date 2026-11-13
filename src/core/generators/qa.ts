import { EXTRA_FIELDS } from '../extraFields';
import type { FieldType } from '../types';
import { produceValue, type FieldSpec, type ProduceContext, type ProduceResult } from './produce';

/**
 * QA test data: values chosen to find bugs rather than to pass validation.
 *  - invalid: a value the field should refuse (wrong format, too short, out of range)
 *  - max: the longest or biggest value the field allows
 *  - over: one past that limit (needs a limit to go past)
 *  - special: quotes, angle brackets, ampersands and other characters that break careless code
 *  - unicode: accents, Hindi, Japanese and an emoji
 *  - spaces: a valid value with spaces around it
 */
export type QaMode = 'invalid' | 'max' | 'over' | 'special' | 'unicode' | 'spaces';
export const QA_MODES: readonly QaMode[] = ['invalid', 'max', 'over', 'special', 'unicode', 'spaces'];
export const isQaMode = (v: unknown): v is QaMode =>
  typeof v === 'string' && (QA_MODES as readonly string[]).includes(v);

const ok = (value: string): ProduceResult => ({ ok: true, value });
const fail = (reason: string): ProduceResult => ({ ok: false, reason });

/** Inputs that hold free text, so any string can be typed into them. */
const TEXTUAL = new Set(['text', 'email', 'tel', 'url', 'search', 'password', 'textarea', 'contenteditable', '']);

/** Types made of digits. */
const NUMERIC_TYPES = new Set<string>([
  'phone',
  'pincode',
  'cardNumber',
  'cvv',
  'otp',
  'aadhaar',
  'bankAccount',
  'age',
  'pin',
  'quantity',
  'rating',
  'percentage',
  'salary',
  'experience',
  'gradYear',
  'marks',
  'uan',
  'esic',
  'micr',
  'din',
  'pnr',
  'utr',
  'imei',
]);
/** Types whose text is a date or a time in a particular written form. */
const DATE_TYPES = new Set<string>([
  'dob',
  'currentDate',
  'currentTime',
  'randomTime',
  'cardExpiry',
  'futureDate',
  'pastDate',
  'appointmentDate',
]);

const SPECIAL = `O'Brien "Test" <b>&amp;</b> 100% \\ / ; --`;
const UNICODE = 'Ünïcödé Ñoño 日本語 हिन्दी 🙂';
const DEFAULT_MAX = 255;
const LONG_TEXT_MAX = 5000;

/** The first `n` characters, never cutting an emoji in half. */
function fit(text: string, n: number): string {
  return Array.from(text).slice(0, Math.max(0, n)).join('');
}

/** `unit` repeated and cut to exactly `n` characters. */
function repeatTo(unit: string, n: number): string {
  if (n <= 0) return '';
  return fit(unit.repeat(Math.ceil(n / Array.from(unit).length)), n);
}

const maxOf = (spec: FieldSpec): number | undefined => spec.constraints.maxLength;

const INVALID: Partial<Record<FieldType, string[]>> = {
  firstName: ['1234567', '@#$%^&*()'],
  lastName: ['1234567', '@#$%^&*()'],
  fullName: ['1234567', '@#$%^&*()'],
  username: ['a', 'bad name!!'],
  email: ['plainaddress', 'name@', '@example.com', 'name@@example.com'],
  password: ['123', 'a'],
  phone: ['abc123', '12345', '+++'],
  pincode: ['12', 'ABCDE'],
  address1: ['@@@'],
  address2: ['@@@'],
  city: ['12345'],
  state: ['12345'],
  country: ['12345'],
  company: ['@@@'],
  jobTitle: ['12345'],
  dob: ['99/99/9999'],
  age: ['-5', 'abc', '999'],
  website: ['not a url', 'http//missing-colon'],
  cardNumber: ['1234 5678 9012 3456'],
  cardExpiry: ['13/99'],
  cvv: ['12'],
  otp: ['abcd'],
  aadhaar: ['123'],
  pan: ['12345'],
  gstin: ['123'],
  ifsc: ['ABCD'],
  bankAccount: ['12'],
  longText: ['   '],
  currentDate: ['99/99/9999'],
  currentTime: ['25:99'],
  randomTime: ['25:99'],
};

function emailOf(length: number): string {
  const domain = '@example.com';
  const local = Math.max(1, Math.min(64, length - domain.length));
  return `${'a'.repeat(local)}${domain}`;
}

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const isNum = (v: string | undefined): v is string => v !== undefined && v !== '' && Number.isFinite(Number(v));

/** Number sliders, number boxes, date and time pickers: the browser itself limits what they hold. */
function pickerValue(spec: FieldSpec, mode: QaMode, ctx: ProduceContext): ProduceResult {
  const { inputType, constraints: c } = spec;
  const valid = (): ProduceResult => produceValue(spec, ctx);
  if (inputType === 'number' || inputType === 'range') {
    switch (mode) {
      case 'invalid':
        if (isNum(c.min)) return ok(String(Number(c.min) - 1));
        if (isNum(c.max)) return ok(String(Number(c.max) + 1));
        return ok('-1');
      case 'max':
        return ok(isNum(c.max) ? c.max : '2147483647');
      case 'over':
        return isNum(c.max) ? ok(String(Number(c.max) + 1)) : fail('This field has no maximum to go past');
      case 'special':
        return ok(isNum(c.min) ? c.min : '0');
      default:
        return valid();
    }
  }
  if (inputType === 'date') {
    switch (mode) {
      case 'invalid':
        if (c.max) return ok(addDays(c.max, 1));
        if (c.min) return ok(addDays(c.min, -1));
        return ok('2999-12-31');
      case 'max':
        return ok(c.max ? c.max.slice(0, 10) : '2099-12-31');
      case 'over':
        return c.max ? ok(addDays(c.max, 1)) : fail('This field has no latest date to go past');
      case 'special':
        return ok('2024-02-29');
      default:
        return valid();
    }
  }
  if (inputType === 'time') {
    if (mode === 'invalid') return fail('A time picker only holds real times, so there is no invalid value to enter');
    if (mode === 'max') return ok(c.max ?? '23:59');
    if (mode === 'over') return fail('A time picker cannot hold a time past its limit');
    if (mode === 'special') return ok(c.min ?? '00:00');
    return valid();
  }
  if (mode === 'invalid')
    return fail('This kind of picker only holds valid values, so there is no invalid value to enter');
  if (mode === 'over') return fail('This kind of picker cannot go past its limit');
  return valid();
}

function textValue(spec: FieldSpec, mode: QaMode, ctx: ProduceContext): ProduceResult {
  const { type, inputType } = spec;
  const max = maxOf(spec);
  const asNumeric = NUMERIC_TYPES.has(type);
  const isEmail = type === 'email' || inputType === 'email';
  const isUrl = type === 'website' || inputType === 'url';
  const isPassword = type === 'password';
  const base = type === 'longText' ? LONG_TEXT_MAX : DEFAULT_MAX;

  if (mode === 'invalid') {
    // A type with a fixed shape (an ID, a code) is refused by anything that breaks the shape.
    const shaped = type in EXTRA_FIELDS && EXTRA_FIELDS[type as keyof typeof EXTRA_FIELDS].format !== undefined;
    const list =
      (type !== 'custom' && type !== 'unknown' ? INVALID[type] : undefined) ??
      (shaped ? ['??##', 'not valid'] : ['   ']);
    const min = spec.constraints.minLength;
    // A field that states a minimum length: one character short of it is the sharpest test.
    if (min !== undefined && min > 1 && !isEmail && !asNumeric) return ok(repeatTo('a', min - 1));
    return ok(list[ctx.rng.int(0, list.length - 1)] as string);
  }

  if (mode === 'spaces') {
    const valid = produceValue(spec, ctx);
    if (!valid.ok) return valid;
    const room = max !== undefined ? max - 4 : undefined;
    const inner = room !== undefined ? fit(valid.value, room) : valid.value;
    return ok(`  ${inner}  `);
  }

  if (DATE_TYPES.has(type)) {
    // A date or time in a particular written form: only the form can be tested, so use a normal value.
    if (mode === 'over') return fail('A date has no length limit to go past');
    return produceValue(spec, ctx);
  }

  if (mode === 'max' || mode === 'over') {
    if (mode === 'over' && max === undefined) return fail('This field has no maximum length to go past');
    const length = mode === 'over' ? (max as number) + 1 : (max ?? base);
    if (isEmail) return ok(fit(emailOf(length), length) || 'a@b.co');
    if (isUrl) return ok(fit(`https://${'a'.repeat(Math.max(1, length - 20))}.example.com`, length));
    if (asNumeric) return ok(ctx.rng.digits(length, true));
    if (isPassword) return ok(repeatTo('Aa1!', length));
    return ok(repeatTo('Abcdefghi ', length).replace(/ $/, 'x'));
  }

  if (mode === 'special') {
    if (isEmail) return ok(`o'brien+test&co@example.com`);
    if (isUrl) return ok('https://example.com/path?q=a b&x="1"#frag<>');
    if (asNumeric) return ok(fit('+(123)-456.789', max ?? 14));
    if (isPassword) return ok(fit(`P@ss w0rd "'<>\\`, max ?? 64));
    return ok(fit(SPECIAL, max ?? SPECIAL.length));
  }

  // unicode
  if (isEmail) return ok('tëst.üser@example.com');
  if (isUrl) return ok('https://bücher.example/日本語');
  if (asNumeric) return ok(fit('１２３４５６７８９０', max ?? 10));
  if (isPassword) return ok(fit('Pässwörd१२३!', max ?? 64));
  return ok(fit(UNICODE, max ?? Array.from(UNICODE).length));
}

/** A value for QA testing the field, or the reason there is none. */
export function produceQaValue(spec: FieldSpec, mode: QaMode, ctx: ProduceContext): ProduceResult {
  if (TEXTUAL.has(spec.inputType)) return textValue(spec, mode, ctx);
  return pickerValue(spec, mode, ctx);
}
