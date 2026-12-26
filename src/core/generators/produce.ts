import { FIELD_LABELS } from '../fieldTypes';
import { EXTRA_FIELDS } from '../extraFields';
import { DATE_TYPES, NUMERIC_TYPES, type ValuePart } from '../fieldKinds';
import type { Constraints, FieldType } from '../types';
import {
  formatDate,
  formatTime,
  localIsoDate,
  localTime,
  parseDateInput,
  parseTimeInput,
  type DateFormat,
  type TimeFormat,
} from './dates';
import {
  generateLorem,
  generatePassword,
  generateShortText,
  generateWord,
  type GeneratedType,
  type GeneratorOptions,
  type Identity,
} from './identity';
import { EXTRA_VARIANTS } from './extras';
import { LOCALES } from './locales';
import { compilePattern, isSlowPattern, synthesizeFromPattern } from './pattern';
import { COUNTRY_CODES, stateCode } from './regions';
import { hashSeed, Rng } from './rng';

/** What the filler knows about a concrete form control. */
export interface FieldSpec {
  /** A built-in type, or 'custom' for one of the user's own fields (its values come with the fill). */
  type: FieldType | 'custom';
  /** The control's `type` attribute, or 'textarea' / 'select' / 'contenteditable'. */
  inputType: string;
  constraints: Constraints;
  /** The format a text field says it wants dates in (from its placeholder, label or pattern). */
  dateFormat?: DateFormat;
  /** The time form a text field says it wants (24-hour or 12-hour). */
  timeFormat?: TimeFormat;
  /** The control holds one piece of the value: a day, month or year, or a country's code. */
  part?: ValuePart;
  /** An expiry field that wants MM/YYYY. */
  longYear?: boolean;
  /** The highest grade, for a CGPA or GPA field. */
  gradeMax?: number;
}

/** A spec for one of the built-in types. */
type BuiltinSpec = FieldSpec & { type: FieldType };

export interface ProduceContext {
  identity: Identity;
  rng: Rng;
  opts: GeneratorOptions;
  /** One password that suits every password box of the page, so a password and its confirmation agree. */
  password?: string;
}

export type ProduceResult = { ok: true; value: string } | { ok: false; reason: string };

const fail = (reason: string): ProduceResult => ({ ok: false, reason });

/** Types whose text may be shortened to fit maxlength without becoming invalid. */
const TRUNCATABLE = new Set<FieldType>([
  'fullName',
  'address1',
  'address2',
  'company',
  'jobTitle',
  'longText',
  'city',
  'state',
  'country',
  'firstName',
  'lastName',
  'unknown',
]);

/** Two or three letters of these mean a code ("GA", "IND"), so they are never cut that short. */
const CODED = new Set<FieldType>(['state', 'country']);

/** Types that are never synthesized from a bare `pattern` (structure or checksum matters). */
const NO_SYNTHESIS = new Set<FieldType>([
  'email',
  'website',
  'cardNumber',
  'aadhaar',
  'pan',
  'gstin',
  'ifsc',
  'cardExpiry',
  'dob',
  'currentDate',
  'currentTime',
  'randomTime',
  'futureDate',
  'pastDate',
  'appointmentDate',
  'iban',
  'imei',
  'isbn',
  'upi',
  'uuid',
  'ip',
]);

/** Dates measured from today: how many days away they are, at the nearest and the furthest. */
const RELATIVE_DATES: Partial<Record<FieldType, [number, number]>> = {
  futureDate: [7, 90],
  pastDate: [-365, -30],
  appointmentDate: [2, 30],
};

// ---------- helpers ----------

const pad2 = (n: number): string => String(n).padStart(2, '0');

function groupDigits(s: string, sizes: number[], sep: string): string {
  const out: string[] = [];
  let i = 0;
  for (const size of sizes) {
    out.push(s.slice(i, i + size));
    i += size;
  }
  if (i < s.length) out.push(s.slice(i));
  return out.filter(Boolean).join(sep);
}

function truncateWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut;
  return base.replace(/[\s,.;:-]+$/, '');
}

function parseNum(s: string | undefined): number | undefined {
  if (s === undefined || s === '' || s === 'any') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** One date in every common written form, the field's own format first. */
function dateCandidates(iso: string, localeOrder: 'DMY' | 'MDY', fmt?: DateFormat): string[] {
  const all: DateFormat[] = [
    ...(fmt ? [fmt] : []),
    { order: localeOrder, sep: '/' },
    { order: 'YMD', sep: '-' },
    { order: 'DMY', sep: '-' },
    { order: 'DMY', sep: '/' },
    { order: 'MDY', sep: '/' },
    { order: 'DMY', sep: '.' },
  ];
  return [...new Set(all.map((f) => formatDate(iso, f)))];
}

/** One time in the common written forms, the field's own form first. */
function timeCandidates(hhmm: string, fmt?: TimeFormat): string[] {
  const forms = [fmt ? formatTime(hhmm, fmt) : hhmm, hhmm, formatTime(hhmm, { hour12: true })];
  const unpadded = formatTime(hhmm, { hour12: true }).replace(/^0/, '');
  return [...new Set([...forms, unpadded])];
}

/** Ordered alternative renderings of a type's value; first is the preferred one. */
function candidates(
  type: FieldType,
  ctx: ProduceContext,
  c: Constraints,
  dateFormat?: DateFormat,
  timeFormat?: TimeFormat,
  longYear = false,
): string[] {
  const { identity: id, rng, opts } = ctx;
  const locale = LOCALES[id.locale];
  const v = (t: GeneratedType): string => id.values[t];

  switch (type) {
    case 'phone': {
      const p = v('phone');
      return [p, locale.intlPhone(p), `${locale.dialCode} ${p}`, groupDigits(p, [5, 5], ' ')];
    }
    case 'pincode': {
      const p = v('pincode');
      return [p, p.replace(/\s/g, '')];
    }
    case 'cardNumber': {
      const n = v('cardNumber');
      const sizes = id.cardBrand === 'amex' ? [4, 6, 5] : [4, 4, 4, 4];
      return [n, groupDigits(n, sizes, ' '), groupDigits(n, sizes, '-')];
    }
    case 'cardExpiry': {
      const { month, year } = id.expiry;
      const short = `${pad2(month)}/${pad2(year % 100)}`;
      const long = `${pad2(month)}/${year}`;
      return [
        ...(longYear ? [long, short] : [short, long]),
        `${pad2(month)}${pad2(year % 100)}`,
        `${pad2(month)} / ${pad2(year % 100)}`,
        `${year}-${pad2(month)}`,
      ];
    }
    case 'aadhaar': {
      const a = v('aadhaar');
      return [a, groupDigits(a, [4, 4, 4], ' '), groupDigits(a, [4, 4, 4], '-')];
    }
    case 'dob':
      return dateCandidates(id.dobISO, locale.dateOrder, dateFormat);
    case 'currentDate':
      return dateCandidates(id.values.currentDate, locale.dateOrder, dateFormat);
    case 'futureDate':
    case 'pastDate':
    case 'appointmentDate':
      return dateCandidates(id.values[type], locale.dateOrder, dateFormat);
    case 'currentTime':
      return timeCandidates(id.values.currentTime, timeFormat);
    case 'randomTime':
      return timeCandidates(id.values.randomTime, timeFormat);
    case 'password': {
      const rules = opts.password;
      const min = c.minLength ?? 0;
      const max = c.maxLength ?? Number.POSITIVE_INFINITY;
      const len = Math.min(Math.max(rules.length, min), max);
      const enabled = [rules.upper, rules.lower, rules.digits, rules.symbols].filter(Boolean).length || 2;
      if (len < enabled) return [];
      // Same identity -> same password, so "confirm password" fields match.
      // When a limit forces a different length, derive it deterministically.
      const base = v('password');
      return [len === base.length ? base : generatePassword(new Rng(hashSeed(base) + len), rules, len)];
    }
    case 'otp': {
      const min = c.minLength ?? 0;
      const max = c.maxLength ?? 6;
      const len = Math.max(Math.min(6, max), min, 1);
      return [rng.digits(len, true)];
    }
    case 'bankAccount': {
      const min = Math.max(c.minLength ?? 0, 9);
      const max = Math.min(c.maxLength ?? 18, 18);
      if (min > max) return [];
      // The person's own number, so "confirm account number" gets the same one.
      const base = v('bankAccount');
      const len = Math.min(Math.max(base.length, min), max);
      return [len === base.length ? base : new Rng(hashSeed(base) + len).digits(len, true)];
    }
    case 'longText': {
      const min = c.minLength ?? 0;
      // A page with its own pattern wants something short and plain, not paragraphs with punctuation.
      if (c.pattern !== undefined) return [generateShortText(rng, Math.max(min, 8)), generateWord(rng)];
      return [generateLorem(rng, Math.max(220, min + 20))];
    }
    case 'unknown': {
      // No detected type: a short, readable placeholder sized to the field's own limits.
      const min = c.minLength ?? 0;
      return [
        generateShortText(rng, Math.max(min, 8)),
        generateWord(rng),
        ...(c.pattern !== undefined ? [] : [generateLorem(rng, Math.max(min + 20, 40))]),
      ];
    }
    case 'state': {
      const code = stateCode(v('state'));
      return [v('state'), ...(code ? [code] : [])];
    }
    case 'country': {
      const codes = COUNTRY_CODES[id.locale];
      return [v('country'), codes.alpha3, codes.alpha2];
    }
    default: {
      const s = v(type);
      const variants = type in EXTRA_FIELDS ? (EXTRA_VARIANTS[type as keyof typeof EXTRA_VARIANTS]?.(s) ?? []) : [];
      return [...new Set([s, ...variants, s.toUpperCase(), s.toLowerCase()])];
    }
  }
}

function fits(value: string, c: Constraints, re: RegExp | null): boolean {
  if (c.maxLength !== undefined && c.maxLength >= 0 && value.length > c.maxLength) return false;
  if (c.minLength !== undefined && value.length < c.minLength) return false;
  if (c.pattern !== undefined && re) {
    // A pattern like ([a-z]+ ?)+ can take hours to refuse a long text, and would freeze the page.
    if (value.length > 24 && isSlowPattern(c.pattern)) return false;
    if (!re.test(value)) return false;
  }
  return true;
}

/** The forms of one piece of a date (or a code) to try: "07", "7", "July"... */
function pieceForms(type: FieldType, part: ValuePart, id: Identity): string[] {
  if (part === 'dial') return [LOCALES[id.locale].dialCode, LOCALES[id.locale].dialCode.slice(1)];
  if (part === 'code') {
    if (type === 'state') return [stateCode(id.values.state) ?? id.values.state.slice(0, 2).toUpperCase()];
    return [COUNTRY_CODES[id.locale].alpha2, COUNTRY_CODES[id.locale].alpha3];
  }
  if (type === 'cardExpiry') return dateForms(part, { day: 1, month: id.expiry.month, year: id.expiry.year });
  return dateForms(part, piecesOf(type === 'dob' ? id.dobISO : id.values[type as GeneratedType]));
}

interface DatePieces {
  day: number;
  month: number;
  year: number;
}

const piecesOf = (iso: string): DatePieces => {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { day, month, year };
};

const MONTHS = 'January February March April May June July August September October November December'.split(' ');

function dateForms(part: ValuePart, d: DatePieces): string[] {
  if (part === 'day') return [pad2(d.day), String(d.day)];
  if (part === 'year') return [String(d.year), pad2(d.year % 100)];
  const name = MONTHS[d.month - 1] as string;
  return [pad2(d.month), String(d.month), name, name.slice(0, 3)];
}

/** The same piece of a date the user saved; the text as typed when it is not a date. */
function customPieceForms(value: string, type: FieldType | 'custom', part: ValuePart, ctx: ProduceContext): string[] {
  if (part !== 'day' && part !== 'month' && part !== 'year') return [value];
  const iso = parseDateInput(value, ctx.opts.locale);
  if (iso) return dateForms(part, piecesOf(iso));
  const exp = type === 'cardExpiry' ? /^(\d{2})\s*\/?\s*(\d{2}|\d{4})$/.exec(value.trim()) : null;
  return exp ? dateForms(part, { day: 1, month: Number(exp[1]), year: 2000 + (Number(exp[2]) % 100) }) : [value];
}

// ---------- number inputs ----------

function decimalsOf(step: number): number {
  const s = String(step);
  return s.includes('.') ? s.length - s.indexOf('.') - 1 : 0;
}

/** Pick a value in [lo, hi] aligned to `step` from `base`. Returns null if none exists. */
function pickAligned(rng: Rng, lo: number, hi: number, step: number, base: number): number | null {
  const kLo = Math.ceil((lo - base) / step - 1e-9);
  const kHi = Math.floor((hi - base) / step + 1e-9);
  if (kLo > kHi) return null;
  return base + rng.int(kLo, kHi) * step;
}

function isAligned(n: number, step: number, base: number): boolean {
  const q = (n - base) / step;
  return Math.abs(q - Math.round(q)) < 1e-9;
}

/** The usual range of a type's value, for a field whose limits the person's own value doesn't fit. */
function usualRange(type: FieldType | 'custom', now: number): [number, number] | null {
  const year = new Date(now).getUTCFullYear();
  switch (type) {
    case 'unknown':
      return [1, 100];
    case 'age':
      return [21, 55];
    case 'quantity':
      return [1, 10];
    case 'rating':
      return [1, 5];
    case 'percentage':
      return [1, 100];
    case 'marks':
      return [35, 95];
    case 'experience':
      return [0, 30];
    case 'salary':
      return [200_000, 2_500_000];
    case 'gradYear':
      return [year - 15, year];
    default:
      return null;
  }
}

/**
 * The part of the usual range [lo, hi] a field allows. When they don't meet, a range of the same width next to the
 * limit the field does have, so "at least 500" gets 500 or a little more.
 */
function allowedRange(lo: number, hi: number, min?: number, max?: number): [number, number] {
  const a = Math.max(lo, min ?? lo);
  const b = Math.min(hi, max ?? hi);
  if (a <= b) return [a, b];
  return min !== undefined && min > hi
    ? [min, Math.min(min + (hi - lo), max ?? Number.POSITIVE_INFINITY)]
    : [Math.max((max as number) - (hi - lo), min ?? Number.NEGATIVE_INFINITY), max as number];
}

function produceNumber(spec: FieldSpec, ctx: ProduceContext, custom?: string): ProduceResult {
  const { constraints: c, type } = spec;
  const min = parseNum(c.min);
  const max = parseNum(c.max);
  const stated = parseNum(c.step);
  // A step of zero or less is ignored by the browser.
  const step = stated !== undefined && stated > 0 ? stated : 1;
  const base = min ?? 0;
  const decimals = Math.max(decimalsOf(step), decimalsOf(base));
  const label = type === 'custom' ? 'Your value' : FIELD_LABELS[type];
  const inRange = (n: number): boolean =>
    (min === undefined || n >= min) &&
    (max === undefined || n <= max) &&
    (c.step === 'any' || isAligned(n, step, base));

  if (custom === undefined) {
    if (type === 'unknown' && !ctx.opts.fillUnknown) {
      return fail('Field type not recognised. Choose a type to fill it');
    }
    if (min !== undefined && max !== undefined && min > max) return fail('The number range on this field is empty');
    if (spec.part && type !== 'custom' && type !== 'unknown') {
      const hit = pieceForms(type, spec.part, ctx.identity).find((v) => /^\d+$/.test(v) && inRange(Number(v)));
      return hit === undefined ? fail("No value fits this field's min, max and step") : { ok: true, value: hit };
    }
    if (type === 'custom' || (type !== 'unknown' && !NUMERIC_TYPES.has(type)))
      return fail(`A number field can't hold a ${label.toLowerCase()}`);
  }

  let raw: string | undefined = custom;
  if (raw === undefined) {
    // The person's own value first, so an age agrees with the date of birth.
    const own = type === 'unknown' || type === 'custom' || spec.gradeMax ? [] : candidates(type, ctx, c);
    raw = own.find((v) => /^-?\d+(\.\d+)?$/.test(v)) ?? own[0];
    // A coordinate is rounded to as many decimals as the field's step allows.
    if (raw !== undefined && (type === 'latitude' || type === 'longitude') && c.step !== 'any') {
      raw = Number(raw).toFixed(decimalsOf(step));
    }
    const usual: [number, number] | null = spec.gradeMax
      ? [spec.gradeMax * 0.6, spec.gradeMax * 0.95]
      : usualRange(type, ctx.opts.now);
    if (usual && (raw === undefined || !inRange(Number(raw)))) {
      const fine = spec.gradeMax && c.step === 'any' ? 0.1 : step;
      const [wide, hi] = allowedRange(usual[0], usual[1], min, max);
      // None of these goes below nothing on its own (only a field that asks for it does), and no percentage is over 100.
      const lo = type !== 'unknown' && min === undefined && hi > 0 ? Math.max(wide, step) : wide;
      if (type === 'percentage' && lo > 100) return fail("No value fits this field's min, max and step");
      const picked =
        pickAligned(ctx.rng, lo, hi, fine, base) ??
        // The step is wider than the usual range: anywhere the field allows.
        pickAligned(ctx.rng, min ?? lo - 10 * fine, max ?? hi + 10 * fine, fine, base);
      if (picked === null) return fail("No value fits this field's min, max and step");
      return { ok: true, value: picked.toFixed(Math.max(decimals, decimalsOf(fine))) };
    }
  }
  if (raw === undefined || !/^-?\d+(\.\d+)?$/.test(raw)) return fail(`"${raw ?? ''}" is not a number`);
  const n = Number(raw);
  if (min !== undefined && n < min) return fail(`${label} is below this field's minimum (${min})`);
  if (max !== undefined && n > max) return fail(`${label} is above this field's maximum (${max})`);
  if (c.step !== 'any' && !isAligned(n, step, base)) return fail(`${label} doesn't match this field's step (${step})`);
  return { ok: true, value: raw };
}

// ---------- date / time inputs ----------

const MS_DAY = 86_400_000;
const dayOf = (iso: string): number => Math.floor(Date.parse(`${iso}T00:00:00Z`) / MS_DAY);
const isoOfDay = (day: number): string => new Date(day * MS_DAY).toISOString().slice(0, 10);

function parseTimeOfDay(s: string | undefined): number | undefined {
  const m = s ? /^(\d{2}):(\d{2})/.exec(s) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}
const fmtTime = (mins: number): string => `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;

const MINUTES_A_DAY = 24 * 60;

/** Whole minutes between the times a step in seconds allows (a 90-second step meets a whole minute every 3). */
function stepMinutes(step: string | undefined): number {
  const seconds = parseNum(step);
  if (seconds === undefined || seconds <= 0) return 1;
  let s = Math.max(1, Math.round(seconds));
  while (s % 60 !== 0) s += Math.max(1, Math.round(seconds));
  return s / 60;
}

/** A time of day within the limits, in minutes. `base` is where the steps are counted from. */
function pickTime(rng: Rng, c: Constraints, base = parseTimeOfDay(c.min) ?? 0): number | null {
  const min = parseTimeOfDay(c.min);
  const max = parseTimeOfDay(c.max);
  // A range such as 22:00 to 06:00 runs past midnight: use the part before it.
  const last = min !== undefined && max !== undefined && min > max ? MINUTES_A_DAY - 1 : max;
  const step = stepMinutes(c.step);
  const [lo, hi] = allowedRange(9 * 60, 17 * 60, min, last);
  const from = base % step;
  return (
    pickAligned(rng, lo, Math.min(hi, MINUTES_A_DAY - 1), step, from) ??
    pickAligned(rng, min ?? 0, last ?? MINUTES_A_DAY - 1, step, from)
  );
}

/** ISO week ("2026-W05") of a day number. */
function weekOfDay(day: number): string {
  // The week belongs to the year its Thursday is in.
  const thursday = day - ((day + 3) % 7) + 3;
  const year = new Date(thursday * MS_DAY).getUTCFullYear();
  const first = Math.floor(Date.UTC(year, 0, 1) / MS_DAY);
  return `${year}-W${pad2(Math.floor((thursday - first) / 7) + 1)}`;
}

/** The Monday of an ISO week, as a day number. */
function mondayOf(week: string | undefined): number | undefined {
  const m = week ? /^(\d{4})-W(\d{2})$/.exec(week) : null;
  if (!m) return undefined;
  const jan4 = Math.floor(Date.UTC(Number(m[1]), 0, 4) / MS_DAY);
  return jan4 - ((jan4 + 3) % 7) + (Number(m[2]) - 1) * 7;
}

/** Today's date (or the current time) for a date/time input, in the user's own time zone. */
function currentTemporal(kind: string, c: Constraints, now: number): ProduceResult {
  const date = localIsoDate(now);
  const value =
    kind === 'time'
      ? localTime(now)
      : kind === 'month'
        ? date.slice(0, 7)
        : kind === 'week'
          ? weekOfDay(dayOf(date))
          : kind === 'datetime-local'
            ? `${date}T${localTime(now)}`
            : date;
  return fitsTemporal(kind, value, c)
    ? { ok: true, value }
    : fail(
        kind === 'time'
          ? "The current time is outside this field's allowed range"
          : "Today's date is outside this field's allowed range",
      );
}

/** The current time, or a random one, for a time or datetime-local input. */
function timeTemporal(
  type: 'currentTime' | 'randomTime',
  kind: string,
  c: Constraints,
  ctx: ProduceContext,
): ProduceResult {
  const { rng, opts } = ctx;
  if (kind !== 'time' && kind !== 'datetime-local') {
    return fail(`A ${kind} field can't hold a ${FIELD_LABELS[type].toLowerCase()}`);
  }
  const date = localIsoDate(opts.now);
  if (type === 'currentTime') {
    const now = localTime(opts.now);
    const value = kind === 'time' ? now : `${date}T${now}`;
    return fitsTemporal(kind, value, c)
      ? { ok: true, value }
      : fail("The current time is outside this field's allowed range");
  }
  if (kind === 'time') {
    const t = pickTime(rng, c);
    return t === null ? fail("No time fits this field's min, max and step") : { ok: true, value: fmtTime(t) };
  }
  // datetime-local: a random time today, within the limits that apply on today's boundary.
  const t = timeOnDay(rng, c, date);
  if (t === null) return fail("No time fits this field's min, max and step");
  const value = `${date}T${fmtTime(t)}`;
  return fitsTemporal(kind, value, c) ? { ok: true, value } : fail("Today is outside this field's allowed range");
}

/** A time for a datetime-local input on a given day: the field's limits only bind on their own day. */
function timeOnDay(rng: Rng, c: Constraints, date: string): number | null {
  const tc: Constraints = {};
  if (c.min && c.min.slice(0, 10) === date) tc.min = c.min.slice(11);
  if (c.max && c.max.slice(0, 10) === date) tc.max = c.max.slice(11);
  if (c.step) tc.step = c.step;
  return pickTime(rng, tc, parseTimeOfDay(c.min?.slice(11)) ?? 0);
}

function produceTemporal(spec: BuiltinSpec, ctx: ProduceContext): ProduceResult {
  const { inputType, type, constraints: c } = spec;
  const { rng, identity: id, opts } = ctx;
  const today = Math.floor(opts.now / MS_DAY);
  if (type === 'currentTime' || type === 'randomTime') return timeTemporal(type, inputType, c, ctx);
  const relative = RELATIVE_DATES[type];
  if (type !== 'unknown' && type !== 'dob' && type !== 'cardExpiry' && type !== 'currentDate' && !relative) {
    return fail(`A ${inputType} field can't hold a ${FIELD_LABELS[type].toLowerCase()}`);
  }
  if (relative && inputType === 'time') return fail(`A time field can't hold a ${FIELD_LABELS[type].toLowerCase()}`);
  if (type === 'currentDate') return currentTemporal(inputType, c, opts.now);

  if (inputType === 'time') {
    const t = pickTime(rng, c);
    return t === null ? fail("No time fits this field's min, max and step") : { ok: true, value: fmtTime(t) };
  }

  // The day this person's value falls on, and how far around it is still sensible.
  const own = type === 'dob' ? dayOf(id.dobISO) : relative ? dayOf(id.values[type as GeneratedType]) : null;
  const [near, far] =
    type === 'dob' && own !== null
      ? [own - 3650, Math.min(own + 3650, today - 1)]
      : relative
        ? [today + relative[0], today + relative[1]]
        : [today + 7, today + 60];

  if (inputType === 'month') {
    const mk = (y: number, m: number): number => y * 12 + (m - 1);
    const parse = (s?: string): number | undefined => {
      const m = s ? /^(\d{4})-(\d{2})$/.exec(s) : null;
      return m ? mk(Number(m[1]), Number(m[2])) : undefined;
    };
    const monthOfDay = (day: number): number => {
      const d = new Date(day * MS_DAY);
      return mk(d.getUTCFullYear(), d.getUTCMonth() + 1);
    };
    const min = parse(c.min);
    const max = parse(c.max);
    if (min !== undefined && max !== undefined && min > max) return fail('The month range on this field is empty');
    const preferred = own !== null ? monthOfDay(own) : mk(id.expiry.year, id.expiry.month);
    const usual: [number, number] =
      own !== null ? [monthOfDay(near), monthOfDay(far)] : [monthOfDay(today) + 1, monthOfDay(today) + 61];
    const step = Math.max(1, Math.round(parseNum(c.step) ?? 1));
    // Months are counted from the field's minimum, or from January 1970.
    const base = min ?? mk(1970, 1);
    const fitsHere = (m: number): boolean =>
      (min === undefined || m >= min) && (max === undefined || m <= max) && isAligned(m, step, base);
    const [lo, hi] = allowedRange(usual[0], usual[1], min, max);
    const idx = fitsHere(preferred) ? preferred : (pickAligned(rng, lo, hi, step, base) ?? min ?? null);
    if (idx === null) return fail("No date fits this field's min, max and step");
    return { ok: true, value: `${Math.floor(idx / 12)}-${pad2((idx % 12) + 1)}` };
  }

  const isWeek = inputType === 'week';
  const isDateTime = inputType === 'datetime-local';
  const minMonday = mondayOf(c.min);
  const maxMonday = mondayOf(c.max);
  const minDay = isWeek ? minMonday : c.min ? dayOf(c.min.slice(0, 10)) : undefined;
  const latest = isWeek
    ? maxMonday === undefined
      ? undefined
      : maxMonday + 6
    : c.max
      ? dayOf(c.max.slice(0, 10))
      : undefined;
  // Nobody is born tomorrow, whatever the field allows.
  const maxDay =
    type === 'dob' && (minDay === undefined || minDay < today) ? Math.min(latest ?? today - 1, today - 1) : latest;
  if ((minDay !== undefined && Number.isNaN(minDay)) || (maxDay !== undefined && Number.isNaN(maxDay))) {
    return fail('This field has an unreadable min/max date');
  }
  if (minDay !== undefined && maxDay !== undefined && minDay > maxDay) {
    return fail('The date range on this field is empty');
  }
  const stated = parseNum(c.step);
  const perDay = isDateTime ? 86_400 : 1;
  // Whole days between the dates the step allows (a week input counts in weeks).
  const step = stated !== undefined && stated >= perDay ? Math.round(stated / perDay) * (isWeek ? 7 : 1) : 1;
  const base = minDay ?? (isWeek ? -3 : 0);
  const fitsHere = (d: number): boolean =>
    (minDay === undefined || d >= minDay) && (maxDay === undefined || d <= maxDay) && isAligned(d, step, base);
  const [lo, hi] = allowedRange(near, far, minDay, maxDay);
  const day =
    own !== null && fitsHere(own)
      ? own
      : (pickAligned(rng, lo, hi, step, base) ??
        pickAligned(rng, minDay ?? lo - step, maxDay ?? hi + step, step, base));
  if (day === null) return fail("No date fits this field's min, max and step");
  if (isWeek) return { ok: true, value: weekOfDay(day) };
  const datePart = isoOfDay(day);
  if (!isDateTime) return { ok: true, value: datePart };

  const t = timeOnDay(rng, c, datePart);
  return t === null
    ? fail("No time fits this field's min, max and step")
    : { ok: true, value: `${datePart}T${fmtTime(t)}` };
}

// ---------- text inputs ----------

function describeFailure(first: string | undefined, label: string, c: Constraints): string {
  if (first !== undefined && c.maxLength !== undefined && first.length > c.maxLength) {
    return `Field allows only ${c.maxLength} characters, too short for a valid ${label.toLowerCase()}`;
  }
  if (first !== undefined && c.minLength !== undefined && first.length < c.minLength) {
    return `Field needs at least ${c.minLength} characters, more than a valid ${label.toLowerCase()} has`;
  }
  return `Field's pattern doesn't match a valid ${label.toLowerCase()}`;
}

/** A saved date value in the forms to try for a text field; a value that is not a date is tried as typed. */
function customDateForms(value: string, ctx: ProduceContext, fmt?: DateFormat): string[] {
  const iso = parseDateInput(value, ctx.opts.locale);
  return iso === null ? [value] : dateCandidates(iso, LOCALES[ctx.opts.locale].dateOrder, fmt);
}

/** A saved time in the forms to try for a text field; a value that is not a time is tried as typed. */
function customTimeForms(value: string, fmt?: TimeFormat): string[] {
  const hhmm = parseTimeInput(value);
  return hhmm === null ? [value] : timeCandidates(hhmm, fmt);
}

function produceText(spec: BuiltinSpec, ctx: ProduceContext, customValues?: string[]): ProduceResult {
  const c = spec.constraints;
  let type = spec.type;
  if (type === 'unknown') {
    if (spec.inputType === 'email') type = 'email';
    else if (spec.inputType === 'url') type = 'website';
    else if (spec.inputType === 'tel') type = 'phone';
    else if (spec.inputType === 'password') type = 'password';
    else if (!ctx.opts.fillUnknown) return fail('Field type not recognised. Choose a type to fill it');
    // else: stays 'unknown' and falls through to a generic random placeholder below.
  }
  const label = FIELD_LABELS[type];
  const re = c.pattern !== undefined ? compilePattern(c.pattern) : null;

  const isDate = DATE_TYPES.has(type);
  const isTime = type === 'currentTime' || type === 'randomTime';
  const isCustom = customValues !== undefined && customValues.length > 0;
  // A saved date is written the way this field wants it (DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD...).
  const customPool =
    isCustom && spec.part
      ? customValues.flatMap((v) => customPieceForms(v, type, spec.part as ValuePart, ctx))
      : isCustom && isDate
        ? customValues.flatMap((v) => customDateForms(v, ctx, spec.dateFormat))
        : isCustom && isTime
          ? customValues.flatMap((v) => customTimeForms(v, spec.timeFormat))
          : customValues;
  const pool = isCustom
    ? (customPool as string[])
    : candidates(type, ctx, c, spec.dateFormat, spec.timeFormat, spec.longYear);
  if (!isCustom && spec.part && type !== 'unknown') {
    const piece = pieceForms(type, spec.part, ctx.identity).find((v) => fits(v, c, re));
    return piece !== undefined ? { ok: true, value: piece } : fail(describeFailure(undefined, label, c));
  }
  if (!isCustom && type === 'marks' && spec.gradeMax) {
    const grade = (ctx.rng.int(60, 95) * spec.gradeMax) / 100;
    const hit = [grade.toFixed(1), grade.toFixed(2), String(Math.round(grade))].find((v) => fits(v, c, re));
    if (hit !== undefined) return { ok: true, value: hit };
  }
  if (!isCustom && type === 'password' && ctx.password !== undefined && fits(ctx.password, c, re)) {
    return { ok: true, value: ctx.password };
  }
  const tried: string[] = [];
  for (const cand of pool) {
    tried.push(cand);
    if (fits(cand, c, re)) return { ok: true, value: cand };
    if (!isCustom && TRUNCATABLE.has(type) && c.maxLength !== undefined && !(CODED.has(type) && c.maxLength <= 3)) {
      const short = truncateWords(cand, c.maxLength);
      if (short.length > 0 && fits(short, c, re)) return { ok: true, value: short };
    }
  }

  if (!isCustom && c.pattern !== undefined && !NO_SYNTHESIS.has(type)) {
    // Made from the person's own value, so two fields with the same pattern (password and confirmation) agree.
    const own = type === 'unknown' || type === 'otp' ? null : ctx.identity.values[type];
    const synth = synthesizeFromPattern(c.pattern, own === null ? ctx.rng : new Rng(hashSeed(own + c.pattern)), c);
    if (synth !== null) return { ok: true, value: synth };
  }
  if (isCustom) {
    return fail(`Your saved ${label.toLowerCase()} value doesn't fit this field's limits`);
  }
  if (type === 'email' && ctx.opts.emailAlias) {
    return fail("This field doesn't accept an address with a + alias");
  }
  return fail(describeFailure(tried[0], label, c));
}

// ---------- passwords that must agree ----------

/**
 * One password that every password box of a page accepts, or null when none does. A page often puts its rules on the
 * first box only, and the confirmation must still get the same text.
 */
export function sharedPassword(boxes: readonly Constraints[], ctx: ProduceContext): string | undefined {
  const min = Math.max(0, ...boxes.map((c) => c.minLength ?? 0));
  const max = Math.min(Number.POSITIVE_INFINITY, ...boxes.map((c) => c.maxLength ?? Number.POSITIVE_INFINITY));
  if (min > max) return undefined;
  const lengths: Constraints = {
    ...(min > 0 ? { minLength: min } : {}),
    ...(Number.isFinite(max) ? { maxLength: max } : {}),
  };
  const patterns = [...new Set(boxes.map((c) => c.pattern).filter((x): x is string => x !== undefined))];
  const compiled = patterns.map((p) => [p, compilePattern(p)] as const);
  const good = (v: string): boolean => compiled.every(([p, re]) => fits(v, { ...lengths, pattern: p }, re));
  const plain = candidates('password', ctx, lengths)[0];
  if (plain !== undefined && fits(plain, lengths, null) && good(plain)) return plain;
  for (const p of patterns) {
    const made = synthesizeFromPattern(p, new Rng(hashSeed(ctx.identity.values.password + p)), lengths);
    if (made !== null && good(made)) return made;
  }
  return undefined;
}

// ---------- public entry ----------

/**
 * Produce a value for one control, honoring its constraints. Never returns a
 * value that violates maxlength/minlength/pattern/min/max/step; returns a
 * reason instead so the UI can explain the skip.
 *
 * `customValues`: user-supplied values to try (in order) instead of dummy data.
 */
export function produceValue(spec: FieldSpec, ctx: ProduceContext, customValues?: string[]): ProduceResult {
  const kind = spec.inputType;
  if (spec.type === 'custom') return produceOwn(spec, ctx, customValues ?? []);
  if (kind === 'number' || kind === 'range') {
    if (customValues && customValues.length > 0) {
      let last: ProduceResult = fail('No saved value fits this field');
      for (const cv of customValues) {
        for (const form of spec.part ? customPieceForms(cv, spec.type, spec.part, ctx) : [cv]) {
          last = produceNumber(spec, ctx, form);
          if (last.ok) return last;
        }
      }
      return last;
    }
    return produceNumber(spec, ctx);
  }
  if (kind === 'date' || kind === 'time' || kind === 'datetime-local' || kind === 'month' || kind === 'week') {
    if (customValues && customValues.length > 0) {
      const forms = customValues.map((v) => customTemporalForm(kind, v, ctx));
      const ok = forms.find((v) => fitsTemporal(kind, v, spec.constraints));
      return ok !== undefined
        ? { ok: true, value: ok }
        : fail("Your saved value doesn't fit this field's date/time format or range");
    }
    return produceTemporal(spec as BuiltinSpec, ctx);
  }
  return produceText(spec as BuiltinSpec, ctx, customValues);
}

/** A saved date, written the way a date/time input stores it (a date typed as 21/07/1994 becomes 1994-07-21). */
function customTemporalForm(kind: string, v: string, ctx: ProduceContext): string {
  if (kind === 'time') return parseTimeInput(v) ?? v;
  const iso = parseDateInput(v, ctx.opts.locale);
  if (iso === null) return v;
  if (kind === 'week') return weekOfDay(dayOf(iso));
  return kind === 'month' ? iso.slice(0, 7) : kind === 'datetime-local' ? `${iso}T09:00` : iso;
}

/** A value for one of the user's own fields: their saved values, tried in order, never anything made up. */
function produceOwn(spec: FieldSpec, ctx: ProduceContext, values: string[]): ProduceResult {
  if (values.length === 0) return fail('This field has no saved values yet. Add some in the settings');
  const kind = spec.inputType;
  if (kind === 'number' || kind === 'range') {
    let last: ProduceResult = fail('No saved value fits this field');
    for (const v of values) {
      last = produceNumber(spec, ctx, v);
      if (last.ok) return last;
    }
    return last;
  }
  if (kind === 'date' || kind === 'time' || kind === 'datetime-local' || kind === 'month' || kind === 'week') {
    const ok = values.map((v) => customTemporalForm(kind, v, ctx)).find((v) => fitsTemporal(kind, v, spec.constraints));
    return ok !== undefined
      ? { ok: true, value: ok }
      : fail("None of your saved values fit this field's date or time format or range");
  }
  const re = spec.constraints.pattern !== undefined ? compilePattern(spec.constraints.pattern) : null;
  const hit = values.find((v) => fits(v, spec.constraints, re));
  return hit !== undefined ? { ok: true, value: hit } : fail("None of your saved values fit this field's limits");
}

function fitsTemporal(kind: string, v: string, c: Constraints): boolean {
  const shape: Record<string, RegExp> = {
    date: /^\d{4}-\d{2}-\d{2}$/,
    time: /^\d{2}:\d{2}$/,
    month: /^\d{4}-\d{2}$/,
    week: /^\d{4}-W\d{2}$/,
    'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
  };
  if (!(shape[kind] as RegExp).test(v)) return false;
  if (kind === 'time' && c.min !== undefined && c.max !== undefined && c.min > c.max) return v >= c.min || v <= c.max;
  if (kind !== 'time' && kind !== 'week' && Number.isNaN(Date.parse(kind === 'month' ? `${v}-01` : v))) return false;
  if (c.min !== undefined && v < c.min) return false;
  if (c.max !== undefined && v > c.max) return false;
  return true;
}
