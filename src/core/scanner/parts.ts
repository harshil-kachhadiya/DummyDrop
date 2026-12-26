import { detectFieldType, normalize, type Detection, type Signals } from '../detection';
import { DATE_TYPES, type ValuePart } from '../fieldKinds';
import type { FieldType } from '../types';
import type { FieldOption, ScannedField } from './types';

/** Types a page may split over a day, a month and a year control. */
const splittable = (type: FieldType): boolean => DATE_TYPES.has(type) || type === 'cardExpiry';

const PART_WORDS: [ValuePart, RegExp][] = [
  ['day', /\b(day|dd)\b/],
  ['month', /\b(month|mm|mon)\b/],
  ['year', /\b(year|yyyy|yy)\b/],
];

const AUTOCOMPLETE_PART = /\b(?:bday|cc-exp)-(day|month|year)\b/;

/** Which piece of a date the control's own words name. Null when they name none, or a whole date ("MM/YY"). */
function partFromWords(sig: Signals): ValuePart | null {
  const ac = AUTOCOMPLETE_PART.exec((sig.autocomplete ?? '').toLowerCase());
  if (ac) return ac[1] as ValuePart;
  let found: ValuePart | null = null;
  for (const text of [sig.placeholder, sig.label, sig.ariaLabel, sig.name, sig.id].map(normalize)) {
    if (!text) continue;
    const hits = PART_WORDS.filter(([, re]) => re.test(text));
    if (hits.length > 1) return null;
    if (hits.length === 1 && !found) found = (hits[0] as [ValuePart, RegExp])[0];
  }
  return found;
}

/** Which piece of a date a dropdown lists, from its options. */
function partFromOptions(options: readonly FieldOption[]): ValuePart | null {
  const labels = options.filter((o) => !o.placeholder).map((o) => o.label.trim());
  const count = (re: RegExp): number => labels.filter((l) => re.test(l)).length;
  if (labels.length >= 5 && count(/^(19|20)\d{2}$/) === labels.length) return 'year';
  if (labels.length >= 28 && labels.length <= 31 && count(/^\d{1,2}$/) === labels.length) return 'day';
  if (
    labels.length === 12 &&
    (count(/^\d{1,2}$/) === 12 || count(/^(\d{1,2}\W+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i) === 12)
  )
    return 'month';
  return null;
}

const adopt = (type: FieldType, needsReview = false): Detection => ({
  type,
  confidence: needsReview ? 0.55 : 0.75,
  needsReview,
  alternatives: [],
});

/**
 * Mark a control that holds one piece of a value: the day, month or year of a date, or a country or dialling code.
 * Changes `field` in place.
 */
export function assignPart(field: ScannedField, sig: Signals): void {
  if (field.kind !== 'select' && field.kind !== 'text') return;
  if (!['text', 'tel', 'number', 'select'].includes(field.inputType)) return;
  const { type } = field.detection;
  const words = [sig.label, sig.ariaLabel, sig.placeholder, sig.name, sig.id].map(normalize).join(' | ');

  if ((type === 'country' || type === 'state') && field.kind === 'text' && /\bcode\b/.test(words)) {
    field.part =
      type === 'country' && /\b(phone|tel|mobile|dial(ling)?|isd|calling|contact)\b/.test(words) ? 'dial' : 'code';
    return;
  }
  if (type !== 'unknown' && !splittable(type)) return;
  const part = partFromWords(sig) ?? (field.options ? partFromOptions(field.options) : null);
  if (part) {
    if (type === 'unknown') {
      // "Day" on its own: the heading beside it may say which date it belongs to.
      const own = words.replace(/[|\s]+/g, ' ').trim();
      if (own.length > 40) return;
      const heading = detectFieldType({ inputType: 'text', label: sig.nearby ?? '' }).type;
      if (splittable(heading)) field.detection = adopt(heading);
      else if (field.kind === 'text' && !/^(\s*(birth|dd|mm|yy|yyyy|day|month|year|mon|date)\s*)+$/.test(own)) return;
    }
    field.part = part;
  }
}

/**
 * A row of day / month / year controls belongs to one date: a piece whose own words don't say which takes the type of
 * its neighbours. Changes the fields in place.
 */
export function joinParts(fields: readonly ScannedField[], now = Date.now()): void {
  const isPart = (f: ScannedField | undefined): boolean =>
    f?.part === 'day' || f?.part === 'month' || f?.part === 'year';
  for (let i = 0; i < fields.length;) {
    if (!isPart(fields[i])) {
      i++;
      continue;
    }
    const run: ScannedField[] = [];
    const seen = new Set<string>();
    while (i < fields.length && isPart(fields[i]) && !seen.has((fields[i] as ScannedField).part as string)) {
      const f = fields[i] as ScannedField;
      seen.add(f.part as string);
      run.push(f);
      i++;
    }
    const known = run.find((f) => f.detection.type !== 'unknown')?.detection.type;
    if (run.length > 1 && known) {
      for (const f of run) if (f.detection.type === 'unknown') f.detection = adopt(known);
    } else if (run.length === 3 && !known) {
      const years = run
        .find((f) => f.part === 'year')
        ?.options?.map((o) => Number(o.label))
        .filter((y) => y > 1000);
      const past = years && years.length > 0 && Math.min(...years) < new Date(now).getFullYear() - 18;
      const type: FieldType = past || !years ? 'dob' : 'futureDate';
      for (const f of run) f.detection = adopt(type, true);
    } else if (!known) {
      // A lone "Year" or "Month" that belongs to no date is an ordinary field.
      for (const f of run) delete f.part;
    }
  }
}
