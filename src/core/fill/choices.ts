import { DATE_TYPES, type ValuePart } from '../fieldKinds';
import {
  COUNTRY_CODES,
  LOCALES,
  parseDateInput,
  stateCode,
  type GeneratedType,
  type Identity,
  type Rng,
} from '../generators';
import type { FieldOption } from '../scanner/types';
import type { FieldType } from '../types';

const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

export type Pick = { index: number } | { reason: string };

type Usable = { o: FieldOption; i: number }[];

/**
 * The option that best matches one of the wanted texts: an exact label or value for any of them first, then a label
 * that starts with one, then one that contains it as whole words ("India (+91)", never "British Indian Ocean").
 * The shortest such label is the closest. `loose` also accepts part of a word, for values the user saved.
 */
function findMatch(usable: Usable, wanted: readonly string[], loose = false): number | null {
  const all = wanted.map(norm).filter(Boolean);
  for (const w of all) {
    const exact = usable.find(({ o }) => norm(o.label) === w || norm(o.value) === w);
    if (exact) return exact.i;
  }
  const shortest = (test: (label: string) => boolean): number | null => {
    let best: { i: number; length: number } | null = null;
    for (const { o, i } of usable) {
      const label = norm(o.label);
      if (test(label) && (best === null || label.length < best.length)) best = { i, length: label.length };
    }
    return best?.i ?? null;
  };
  for (const w of all) {
    const hit = shortest((l) => l.startsWith(`${w} `)) ?? shortest((l) => ` ${l} `.includes(` ${w} `));
    if (hit !== null) return hit;
  }
  if (loose) {
    for (const w of all) {
      const hit = w.length >= 3 ? shortest((l) => l.includes(w)) : null;
      if (hit !== null) return hit;
    }
  }
  return null;
}

/** What a set of options is about, when the page's label doesn't say. */
export function typeFromOptions(options: readonly FieldOption[]): FieldType {
  const labels = options.map((o) => norm(o.label));
  const has = (...any: string[]): boolean => any.some((a) => labels.includes(a));
  if ((has('male', 'm', 'man', 'boy') && has('female', 'f', 'woman', 'girl')) || has('male', 'female')) return 'gender';
  if (has('mr') && has('mrs', 'ms', 'miss')) return 'salutation';
  if (has('married') && has('single', 'unmarried')) return 'maritalStatus';
  return 'unknown';
}

/** The texts to look for among the options, for the generated person. */
function wantedFor(type: FieldType, id: Identity): string[] {
  const codes = COUNTRY_CODES[id.locale];
  const country = [id.values.country, codes.alpha2, codes.alpha3, ...codes.also];
  switch (type) {
    case 'unknown':
      return [];
    case 'country':
    case 'phone':
    case 'altPhone':
    case 'whatsapp':
    case 'landline':
      return [...country, LOCALES[id.locale].dialCode];
    case 'state': {
      const code = stateCode(id.values.state);
      return [id.values.state, ...(code ? [code] : [])];
    }
    case 'nationality':
      return [id.values.nationality, ...country];
    case 'gender':
      return id.values.gender === 'Male' ? ['Male', 'M', 'Man', 'Boy'] : ['Female', 'F', 'Woman', 'Girl'];
    case 'salutation':
      return id.values.salutation === 'Mr' ? ['Mr', 'Shri'] : ['Ms', 'Mrs', 'Miss', 'Smt'];
    case 'maritalStatus':
      return id.values.maritalStatus === 'Single' ? ['Single', 'Unmarried'] : [id.values.maritalStatus];
    default:
      return [id.values[type as GeneratedType]];
  }
}

/** An option that is a range of ages ("25-34", "55+") containing this age. */
function ageRange(usable: Usable, age: number): number | null {
  for (const { o, i } of usable) {
    const m = /^\D*(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\D*$/i.exec(o.label);
    if (m && age >= Number(m[1]) && age <= Number(m[2])) return i;
    const open = /^\D*(\d{1,3})\s*(?:\+|and (?:above|over|older))/i.exec(o.label);
    if (open && age >= Number(open[1])) return i;
  }
  return null;
}

/** Month number (1-12) an option represents, if it looks like a month. */
function monthOf(o: FieldOption): number | null {
  const t = norm(o.label) || norm(o.value);
  const n = Number(t);
  if (Number.isInteger(n) && n >= 1 && n <= 12) return n;
  const idx = MONTH_NAMES.findIndex((m) => t === m || t.startsWith(m.slice(0, 3)));
  return idx >= 0 ? idx + 1 : null;
}

function yearOf(o: FieldOption): number | null {
  const t = norm(o.label) || norm(o.value);
  if (/^\d{4}$/.test(t)) return Number(t);
  if (/^\d{2}$/.test(t)) return 2000 + Number(t);
  return null;
}

const dayOf = (o: FieldOption): number | null => {
  const m = /^(\d{1,2})(st|nd|rd|th)?$/.exec(norm(o.label) || norm(o.value));
  return m ? Number(m[1]) : null;
};

/** The day, month and year of the generated person's date for this type. */
function datePieces(type: FieldType, id: Identity): { day: number; month: number; year: number } {
  if (type === 'cardExpiry') return { day: 1, ...id.expiry };
  const iso = type === 'dob' || !DATE_TYPES.has(type) ? id.dobISO : id.values[type as GeneratedType];
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { day, month, year };
}

/** The option for one piece of a date. Falls back to the closest year, so an impossible date is never put together. */
function pickPiece(usable: Usable, part: ValuePart, want: { day: number; month: number; year: number }): number | null {
  const read = part === 'day' ? dayOf : part === 'month' ? monthOf : part === 'year' ? yearOf : null;
  if (!read) return null;
  const goal = want[part as 'day' | 'month' | 'year'];
  let best: { i: number; off: number } | null = null;
  for (const { o, i } of usable) {
    const n = read(o);
    if (n === null) continue;
    // Two-digit years of a birth date are in the last century as often as not.
    const off =
      part === 'year' && /^\d{2}$/.test(norm(o.label)) ? Math.abs((n % 100) - (goal % 100)) : Math.abs(n - goal);
    if (off === 0) return i;
    if (part === 'year' && (best === null || off < best.off)) best = { i, off };
  }
  return best?.i ?? null;
}

/**
 * Choose a real (non-placeholder) option for a <select>.
 * Preference: user's saved values, then an option matching the generated
 * identity (country, state, city, card expiry month/year, dial code), then a
 * seeded random one.
 */
export function pickOption(
  options: FieldOption[],
  detected: FieldType,
  id: Identity,
  rng: Rng,
  custom?: string[],
  part?: ValuePart,
): Pick {
  const type = detected === 'unknown' ? typeFromOptions(options) : detected;
  const usable = options.map((o, i) => ({ o, i })).filter(({ o }) => !o.placeholder);
  if (usable.length === 0) return { reason: 'This dropdown has no selectable options' };

  if (custom && custom.length > 0) {
    for (const c of custom) {
      if (part) {
        // A saved date, for a dropdown that holds only its day, month or year.
        const iso = parseDateInput(c, id.locale);
        const exp = /^(\d{2})\s*\/?\s*(\d{2}|\d{4})$/.exec(c.trim());
        const [y, m, d] = (iso ?? '').split('-').map(Number);
        const want = iso
          ? { day: d as number, month: m as number, year: y as number }
          : exp && type === 'cardExpiry'
            ? { day: 1, month: Number(exp[1]), year: (Number(exp[2]) % 100) + 2000 }
            : null;
        const piece = want ? pickPiece(usable, part, want) : null;
        if (piece !== null) return { index: piece };
      }
      const hit = findMatch(usable, [c], true);
      if (hit !== null) return { index: hit };
    }
    return { reason: "None of your saved values match this dropdown's options" };
  }

  if (part && (type === 'cardExpiry' || DATE_TYPES.has(type))) {
    const piece = pickPiece(usable, part, datePieces(type, id));
    if (piece !== null) return { index: piece };
  }

  if (type === 'age') {
    const range = ageRange(usable, id.age);
    if (range !== null) return { index: range };
  }
  const match = findMatch(usable, wantedFor(type, id));
  if (match !== null) return { index: match };

  // Card expiry month / year dropdowns.
  if (type === 'cardExpiry') {
    const months = usable.map(({ o, i }) => ({ i, m: monthOf(o) })).filter((x) => x.m !== null);
    if (months.length >= Math.min(12, usable.length) && months.length > 0) {
      const hit = months.find((x) => x.m === id.expiry.month);
      if (hit) return { index: hit.i };
    }
    const years = usable.map(({ o, i }) => ({ i, y: yearOf(o) })).filter((x) => x.y !== null);
    if (years.length > 0) {
      const hit = years.find((x) => x.y === id.expiry.year) ?? years.find((x) => (x.y as number) > id.expiry.year);
      if (hit) return { index: hit.i };
    }
  }

  return { index: rng.pick(usable).i };
}

/** Choose one radio of a group. */
export function pickRadio(options: FieldOption[], rng: Rng, custom?: string[], id?: Identity): Pick {
  const all = options.map((o, i) => ({ o, i }));
  if (custom && custom.length > 0) {
    for (const c of custom) {
      const hit = findMatch(all, [c], true);
      if (hit !== null) return { index: hit };
    }
    return { reason: "None of your saved values match this group's options" };
  }
  if (id) {
    // Gender, title and marital status belong to the generated person, like the name does.
    const hit = findMatch(all, wantedFor(typeFromOptions(options), id));
    if (hit !== null) return { index: hit };
  }
  const preferred = all.filter(
    ({ o }) => !/^(other|others|prefer not|rather not|none|n a|na|not applicable|not specified)\b/.test(norm(o.label)),
  );
  const pool = preferred.length > 0 ? preferred : all;
  if (pool.length === 0) return { reason: 'This group has no options' };
  return { index: rng.pick(pool).i };
}

const MARKETING =
  /\b(newsletter|marketing|promo|promotional|promotions|offers?|subscribe|subscription|updates?|spam|sms|whatsapp|notifications?|deals|mailing list|partners?)\b/;
const AGREEMENT =
  /\b(terms|conditions|agree|accept|consent|privacy|policy|declaration|certify|acknowledge|i am over|i am at least|over 18|18 years)\b/;

export type CheckboxDecision = { checked: boolean } | { reason: string };

/** Sensible tick/untick decision for a checkbox, based on its meaning. */
export function decideCheckbox(label: string, required: boolean): CheckboxDecision {
  const text = norm(label);
  if (required) return { checked: true };
  if (MARKETING.test(text)) return { checked: false };
  if (AGREEMENT.test(text)) return { checked: true };
  return { reason: 'Left unchanged: not clear whether this box should be ticked' };
}
