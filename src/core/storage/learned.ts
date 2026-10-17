import { FIELD_TYPES, type FieldType } from '../types';

/**
 * Field wording the user has taught DummyDrop, across sites: wording -> type -> the hosts where the user chose it.
 * A type is only trusted once it has been chosen for the same wording on two different sites.
 */
export type Learned = Record<string, Partial<Record<FieldType, string[]>>>;

export const LEARNED_LIMITS = { wordings: 500, hostsPerType: 12, wordingLength: 60 } as const;

const LEARNABLE = new Set<string>(FIELD_TYPES.filter((t) => t !== 'unknown'));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lenient clean-up of whatever is in storage. */
export function normalizeLearned(raw: unknown): Learned {
  const out: Learned = {};
  if (!isObj(raw)) return out;
  for (const [wording, types] of Object.entries(raw)) {
    if (Object.keys(out).length >= LEARNED_LIMITS.wordings) break;
    if (wording === '' || wording.length > LEARNED_LIMITS.wordingLength || !isObj(types)) continue;
    const entry: Learned[string] = {};
    for (const [type, hosts] of Object.entries(types)) {
      if (!LEARNABLE.has(type) || !Array.isArray(hosts)) continue;
      const clean = [
        ...new Set(hosts.filter((h): h is string => typeof h === 'string' && h !== '' && h.length <= 253)),
      ];
      if (clean.length > 0) entry[type as FieldType] = clean.slice(-LEARNED_LIMITS.hostsPerType);
    }
    if (Object.keys(entry).length > 0) out[wording] = entry;
  }
  return out;
}
