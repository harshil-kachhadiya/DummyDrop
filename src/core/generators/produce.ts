import { FIELD_LABELS } from '../fieldTypes';
import type { Constraints, FieldType } from '../types';
import { generateLorem, generatePassword, type GeneratedType, type GeneratorOptions, type Identity } from './identity';
import { LOCALES } from './locales';
import { compilePattern, synthesizeFromPattern } from './pattern';
import { hashSeed, Rng } from './rng';

/** What the filler knows about a concrete form control. */
export interface FieldSpec {
  type: FieldType;
  /** The control's `type` attribute, or 'textarea' / 'select' / 'contenteditable'. */
  inputType: string;
  constraints: Constraints;
}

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
]);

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

function formatDate(iso: string, order: 'DMY' | 'MDY', sep: string): string {
  const [y, m, d] = iso.split('-') as [string, string, string];
  return order === 'DMY' ? `${d}${sep}${m}${sep}${y}` : `${m}${sep}${d}${sep}${y}`;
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

/** Ordered alternative renderings of a type's value; first is the preferred one. */
function candidates(type: FieldType, ctx: ProduceContext, c: Constraints): string[] {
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
    case 'dob': {
      const iso = id.dobISO;
      return [
        formatDate(iso, locale.dateOrder, '/'),
        iso,
        formatDate(iso, 'DMY', '-'),
        formatDate(iso, 'DMY', '/'),
        formatDate(iso, 'MDY', '/'),
      ];
    }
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
    case 'unknown':
      return [];
    default: {
      const s = v(type);
      return [s, s.toUpperCase(), s.toLowerCase()];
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
  const label = FIELD_LABELS[type];

  let raw: string | undefined = custom;
  if (raw === undefined) {
    if (type === 'unknown' || type === 'age') {
      const lo = min ?? (type === 'age' ? 21 : 1);
      const hi = max ?? Math.max(lo, type === 'age' ? 55 : lo + 99);
      if (hi < lo) return fail('The number range on this field is empty');
      const picked = pickAligned(ctx.rng, lo, hi, step, base);
      if (picked === null) return fail("No value fits this field's min, max and step");
      return { ok: true, value: picked.toFixed(decimalsOf(step)) };
    }
    if (!NUMERIC_TYPES.has(type)) return fail(`A number field can't hold a ${label.toLowerCase()}`);
    raw = candidates(type, ctx, c)[0];
  }
  if (raw === undefined || !/^-?\d+(\.\d+)?$/.test(raw)) return fail(`"${raw ?? ''}" is not a number`);
  const n = Number(raw);
  if (min !== undefined && n < min) return fail(`${label} is below this field's minimum (${min})`);
  if (max !== undefined && n > max) return fail(`${label} is above this field's maximum (${max})`);
  if (!isAligned(n, step, base)) return fail(`${label} doesn't match this field's step (${step})`);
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

function produceTemporal(spec: FieldSpec, ctx: ProduceContext): ProduceResult {
  const { inputType, type, constraints: c } = spec;
  const { rng, identity: id, opts } = ctx;
  const today = Math.floor(opts.now / MS_DAY);
  const wantsDob = type === 'dob';
  if (type !== 'unknown' && type !== 'dob' && type !== 'cardExpiry') {
    return fail(`A ${inputType} field can't hold a ${FIELD_LABELS[type].toLowerCase()}`);
  }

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

function produceText(spec: FieldSpec, ctx: ProduceContext, customValues?: string[]): ProduceResult {
  const c = spec.constraints;
  let type = spec.type;
  if (type === 'unknown') {
    if (spec.inputType === 'email') type = 'email';
    else if (spec.inputType === 'url') type = 'website';
    else if (spec.inputType === 'tel') type = 'phone';
    else if (spec.inputType === 'password') type = 'password';
    else return fail('Field type not recognised. Choose a type to fill it');
  }
  const label = FIELD_LABELS[type];
  const re = c.pattern !== undefined ? compilePattern(c.pattern) : null;

  const pool = customValues && customValues.length > 0 ? customValues : candidates(type, ctx, c);
  const isCustom = pool === customValues;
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
      const ok = customValues.find((v) => fitsTemporal(kind, v, spec.constraints));
      return ok !== undefined
        ? { ok: true, value: ok }
        : fail("Your saved value doesn't fit this field's date/time format or range");
    }
    return produceTemporal(spec, ctx);
  }
  return produceText(spec, ctx, customValues);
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
