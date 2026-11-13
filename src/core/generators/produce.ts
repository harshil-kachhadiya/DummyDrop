import { FIELD_LABELS } from '../fieldTypes';
import { EXTRA_FIELDS } from '../extraFields';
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
import { compilePattern, synthesizeFromPattern } from './pattern';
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
}

/** A spec for one of the built-in types. */
type BuiltinSpec = FieldSpec & { type: FieldType };

export interface ProduceContext {
  identity: Identity;
  rng: Rng;
  opts: GeneratorOptions;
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

const NUMERIC_TYPES = new Set<FieldType>([
  'age',
  'pincode',
  'phone',
  'otp',
  'cvv',
  'cardNumber',
  'aadhaar',
  'bankAccount',
  'pin',
  'quantity',
  'rating',
  'percentage',
  'salary',
  'experience',
  'gradYear',
  'marks',
  'latitude',
  'longitude',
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
      return [
        `${pad2(month)}/${pad2(year % 100)}`,
        `${pad2(month)}/${year}`,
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
      const lo = Math.min(Math.max(min, 11), max);
      return [rng.digits(rng.int(lo, Math.max(lo, Math.min(max, 16))), true)];
    }
    case 'longText': {
      const min = c.minLength ?? 0;
      return [generateLorem(rng, Math.max(220, min + 20))];
    }
    case 'unknown': {
      // No detected type: a short, readable placeholder sized to the field's own limits.
      const min = c.minLength ?? 0;
      return [generateShortText(rng, Math.max(min, 8)), generateWord(rng), generateLorem(rng, Math.max(min + 20, 40))];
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
  if (c.pattern !== undefined && re && !re.test(value)) return false;
  return true;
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

function produceNumber(spec: FieldSpec, ctx: ProduceContext, custom?: string): ProduceResult {
  const { constraints: c, type } = spec;
  const min = parseNum(c.min);
  const max = parseNum(c.max);
  const step = parseNum(c.step) ?? 1;
  const base = min ?? 0;
  const label = type === 'custom' ? 'Your value' : FIELD_LABELS[type];

  let raw: string | undefined = custom;
  if (raw === undefined) {
    if (type === 'unknown' && !ctx.opts.fillUnknown) {
      return fail('Field type not recognised. Choose a type to fill it');
    }
    if (type === 'unknown' || type === 'age') {
      const lo = min ?? (type === 'age' ? 21 : 1);
      const hi = max ?? Math.max(lo, type === 'age' ? 55 : lo + 99);
      if (hi < lo) return fail('The number range on this field is empty');
      const picked = pickAligned(ctx.rng, lo, hi, step, base);
      if (picked === null) return fail("No value fits this field's min, max and step");
      return { ok: true, value: picked.toFixed(decimalsOf(step)) };
    }
    if (type === 'custom' || !NUMERIC_TYPES.has(type))
      return fail(`A number field can't hold a ${label.toLowerCase()}`);
    raw = candidates(type, ctx, c)[0];
  }
  if (raw === undefined || !/^-?\d+(\.\d+)?$/.test(raw)) return fail(`"${raw ?? ''}" is not a number`);
  // A coordinate is rounded to as many decimals as the field's step allows (a whole number when there is no fine step).
  if (custom === undefined && (type === 'latitude' || type === 'longitude') && c.step !== 'any') {
    raw = Number(raw).toFixed(decimalsOf(step));
  }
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

function pickTime(rng: Rng, c: Constraints): number | null {
  const lo = parseTimeOfDay(c.min) ?? 9 * 60;
  const hi = parseTimeOfDay(c.max) ?? Math.max(lo, 17 * 60);
  const stepSec = parseNum(c.step) ?? 60;
  const stepMin = Math.max(1, Math.round(stepSec / 60));
  const base = parseTimeOfDay(c.min) ?? 0;
  return pickAligned(rng, lo, hi, stepMin, base);
}

/** Today's date (or the current time) for a date/time input, in the user's own time zone. */
function currentTemporal(kind: string, c: Constraints, now: number): ProduceResult {
  const date = localIsoDate(now);
  const value =
    kind === 'time'
      ? localTime(now)
      : kind === 'month'
        ? date.slice(0, 7)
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
  const tc: Constraints = {};
  if (c.min && c.min.slice(0, 10) === date) tc.min = c.min.slice(11);
  if (c.max && c.max.slice(0, 10) === date) tc.max = c.max.slice(11);
  if (c.step) tc.step = c.step;
  const t = pickTime(rng, tc);
  if (t === null) return fail("No time fits this field's min, max and step");
  const value = `${date}T${fmtTime(t)}`;
  return fitsTemporal(kind, value, c) ? { ok: true, value } : fail("Today is outside this field's allowed range");
}

function produceTemporal(spec: BuiltinSpec, ctx: ProduceContext): ProduceResult {
  const { inputType, type, constraints: c } = spec;
  const { rng, identity: id, opts } = ctx;
  const today = Math.floor(opts.now / MS_DAY);
  const wantsDob = type === 'dob';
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

  if (inputType === 'month') {
    const mk = (y: number, m: number): number => y * 12 + (m - 1);
    const parse = (s?: string): number | undefined => {
      const m = s ? /^(\d{4})-(\d{2})$/.exec(s) : null;
      return m ? mk(Number(m[1]), Number(m[2])) : undefined;
    };
    const nowD = new Date(opts.now);
    const lo = parse(c.min) ?? mk(nowD.getUTCFullYear(), nowD.getUTCMonth() + 2);
    const hi = parse(c.max) ?? lo + 60;
    const preferred = mk(id.expiry.year, id.expiry.month);
    const idx = preferred >= lo && preferred <= hi ? preferred : lo <= hi ? rng.int(lo, hi) : null;
    if (idx === null) return fail('The month range on this field is empty');
    return { ok: true, value: `${Math.floor(idx / 12)}-${pad2((idx % 12) + 1)}` };
  }

  const isDateTime = inputType === 'datetime-local';
  const minDay = c.min ? dayOf(c.min.slice(0, 10)) : undefined;
  const maxDay = c.max ? dayOf(c.max.slice(0, 10)) : undefined;
  if ((minDay !== undefined && Number.isNaN(minDay)) || (maxDay !== undefined && Number.isNaN(maxDay))) {
    return fail('This field has an unreadable min/max date');
  }
  let day: number;
  if (wantsDob) {
    const dob = dayOf(id.dobISO);
    const lo = minDay ?? dob - 3650;
    const hi = maxDay ?? dob + 3650;
    day = dob >= lo && dob <= hi ? dob : lo <= hi ? rng.int(lo, hi) : Number.NaN;
  } else if (relative) {
    const preferred = dayOf(id.values[type as keyof typeof id.values]);
    const lo = minDay ?? today + relative[0];
    const hi = maxDay ?? today + relative[1];
    day = preferred >= lo && preferred <= hi ? preferred : lo <= hi ? rng.int(lo, hi) : Number.NaN;
  } else {
    const lo = minDay ?? today + 7;
    const hi = maxDay ?? Math.max(lo, lo + 53);
    day = lo <= hi ? rng.int(lo, hi) : Number.NaN;
  }
  if (Number.isNaN(day)) return fail('The date range on this field is empty');
  const datePart = isoOfDay(day);
  if (!isDateTime) return { ok: true, value: datePart };

  // datetime-local: respect min/max time on the boundary days.
  const tc: Constraints = {};
  if (c.min && day === minDay) tc.min = c.min.slice(11);
  if (c.max && day === maxDay) tc.max = c.max.slice(11);
  if (c.step) tc.step = c.step;
  const t = pickTime(rng, tc);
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

  const isDate =
    type === 'dob' ||
    type === 'currentDate' ||
    type === 'futureDate' ||
    type === 'pastDate' ||
    type === 'appointmentDate';
  const isTime = type === 'currentTime' || type === 'randomTime';
  const isCustom = customValues !== undefined && customValues.length > 0;
  // A saved date is written the way this field wants it (DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD...).
  const customPool =
    isCustom && isDate
      ? customValues.flatMap((v) => customDateForms(v, ctx, spec.dateFormat))
      : isCustom && isTime
        ? customValues.flatMap((v) => customTimeForms(v, spec.timeFormat))
        : customValues;
  const pool = isCustom ? (customPool as string[]) : candidates(type, ctx, c, spec.dateFormat, spec.timeFormat);
  const tried: string[] = [];
  for (const cand of pool) {
    tried.push(cand);
    if (fits(cand, c, re)) return { ok: true, value: cand };
    if (!isCustom && TRUNCATABLE.has(type) && c.maxLength !== undefined) {
      const short = truncateWords(cand, c.maxLength);
      if (short.length > 0 && fits(short, c, re)) return { ok: true, value: short };
    }
  }

  if (!isCustom && c.pattern !== undefined && !NO_SYNTHESIS.has(type)) {
    const synth = synthesizeFromPattern(c.pattern, ctx.rng, c);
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
        last = produceNumber(spec, ctx, cv);
        if (last.ok) return last;
      }
      return last;
    }
    return produceNumber(spec, ctx);
  }
  if (kind === 'date' || kind === 'time' || kind === 'datetime-local' || kind === 'month') {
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
  if (kind === 'date' || kind === 'time' || kind === 'datetime-local' || kind === 'month') {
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
    'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
  };
  if (!(shape[kind] as RegExp).test(v)) return false;
  if (kind !== 'time' && Number.isNaN(Date.parse(kind === 'month' ? `${v}-01` : v))) return false;
  if (c.min !== undefined && v < c.min) return false;
  if (c.max !== undefined && v > c.max) return false;
  return true;
}
