import { normalize } from '../detection';
import type { TrackedField } from '../fill';
import { LEARNED_LIMITS, normalizeHost, type Learned } from '../storage';
import type { FieldType } from '../types';

/** A field's label reduced to its words (no digits or punctuation), or null when it says nothing useful. */
export function wordingKey(label: string): string | null {
  const key = normalize(label)
    .replace(/[0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (key.length < 3 || key.length > LEARNED_LIMITS.wordingLength) return null;
  if (key === 'unlabeled field' || key === 'choice') return null;
  return key;
}

/**
 * Note that on `host` the user set fields worded `wording` to `type` (or, with null, took that back). Pure: returns
 * the new memory. A host counts once per type, and choosing another type moves it.
 */
export function recordChoice(learned: Learned, host: string, wording: string, type: FieldType | null): Learned {
  const h = normalizeHost(host);
  const next: Learned = { ...learned };
  const entry = { ...(next[wording] ?? {}) };
  for (const t of Object.keys(entry) as FieldType[]) {
    const kept = (entry[t] ?? []).filter((x) => x !== h);
    if (kept.length > 0) entry[t] = kept;
    else delete entry[t];
  }
  if (type !== null && type !== 'unknown') {
    entry[type] = [...(entry[type] ?? []), h].slice(-LEARNED_LIMITS.hostsPerType);
  }
  if (Object.keys(entry).length === 0) delete next[wording];
  else next[wording] = entry;
  // Keep the memory bounded: drop the oldest wordings first.
  const keys = Object.keys(next);
  if (keys.length > LEARNED_LIMITS.wordings)
    for (const k of keys.slice(0, keys.length - LEARNED_LIMITS.wordings)) delete next[k];
  return next;
}

/** The type to use for this wording, once two different sites agree and no other type has as many. */
export function learnedType(learned: Learned, wording: string): FieldType | null {
  const entry = learned[wording];
  if (!entry) return null;
  const ranked = (Object.entries(entry) as [FieldType, string[]][])
    .map(([type, hosts]) => ({ type, n: hosts.length }))
    .sort((a, b) => b.n - a.n);
  const top = ranked[0];
  if (!top || top.n < 2) return null;
  const second = ranked[1];
  return second && second.n >= top.n ? null : top.type;
}

/** Fields DummyDrop was unsure about, which a learned wording can settle. */
export function unsure(tf: TrackedField): boolean {
  const { field } = tf;
  if (field.kind === 'checkbox' || field.kind === 'radio') return false;
  return field.detection.type === 'unknown' || field.detection.needsReview;
}

/** The learned type for one field, or null. */
export function learnedFor(tf: TrackedField, learned: Learned | undefined): FieldType | null {
  if (!learned || !unsure(tf)) return null;
  const key = wordingKey(tf.field.label);
  return key ? learnedType(learned, key) : null;
}
