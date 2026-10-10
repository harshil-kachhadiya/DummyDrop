import type { Identity, Rng } from '../generators';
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

function findMatch(usable: { o: FieldOption; i: number }[], wanted: string): number | null {
  const w = norm(wanted);
  if (!w) return null;
  const exact = usable.find(({ o }) => norm(o.label) === w || norm(o.value) === w);
  if (exact) return exact.i;
  if (w.length >= 3) {
    const partial = usable.find(({ o }) => norm(o.label).includes(w) || norm(o.value) === w);
    if (partial) return partial.i;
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

/**
 * Choose a real (non-placeholder) option for a <select>.
 * Preference: user's saved values, then an option matching the generated
 * identity (country, state, city, card expiry month/year, dial code), then a
 * seeded random one.
 */
export function pickOption(options: FieldOption[], type: FieldType, id: Identity, rng: Rng, custom?: string[]): Pick {
  const usable = options.map((o, i) => ({ o, i })).filter(({ o }) => !o.placeholder);
  if (usable.length === 0) return { reason: 'This dropdown has no selectable options' };

  if (custom && custom.length > 0) {
    for (const c of custom) {
      const hit = findMatch(usable, c);
      if (hit !== null) return { index: hit };
    }
    return { reason: "None of your saved values match this dropdown's options" };
  }

  const wanted: string[] = [];
  const v = id.values;
  switch (type) {
    case 'country':
      wanted.push(v.country, id.locale);
      break;
    case 'state':
      wanted.push(v.state);
      break;
    case 'city':
      wanted.push(v.city);
      break;
    case 'jobTitle':
      wanted.push(v.jobTitle);
      break;
    case 'company':
      wanted.push(v.company);
      break;
    case 'phone':
      wanted.push(v.country);
      break;
    default:
      break;
  }
  for (const w of wanted) {
    const hit = findMatch(usable, w);
    if (hit !== null) return { index: hit };
  }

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
export function pickRadio(options: FieldOption[], rng: Rng, custom?: string[]): Pick {
  const all = options.map((o, i) => ({ o, i }));
  if (custom && custom.length > 0) {
    for (const c of custom) {
      const hit = findMatch(all, c);
      if (hit !== null) return { index: hit };
    }
    return { reason: "None of your saved values match this group's options" };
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
