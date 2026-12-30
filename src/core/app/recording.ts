import type { TrackedField } from '../fill';
import { validateCustomValue, type ValidationContext } from '../generators';
import { splitRecordedKey } from '../storage/schema';
import { CORE_FIELD_TYPES, isCustomChoice, NEVER_RECORDED_TYPES, type CoreFieldType, type FieldType } from '../types';
import { effectiveType, type SiteChoices } from './orchestrate';

/** The field types a profile has a box for (the profile editor and "Record" both use this list). */
export const PROFILE_TYPES = CORE_FIELD_TYPES.filter(
  (t): t is Exclude<CoreFieldType, 'unknown'> =>
    t !== 'unknown' && t !== 'longText' && t !== 'currentDate' && t !== 'currentTime' && t !== 'randomTime',
);

const PROFILE_TYPE_SET = new Set<string>(PROFILE_TYPES);

/**
 * Leave out what the user has marked as a sensitive type (a card number, say) that detection did not recognise.
 * The page can't do this itself: it knows only the detected types. `skipped` includes the ones it left out.
 */
export function withoutSensitive(
  captured: { values: Readonly<Record<string, string>>; skipped: number },
  fields: readonly TrackedField[],
  choices: SiteChoices | undefined,
): { values: Record<string, string>; skipped: number } {
  const sensitive = new Set(
    fields.filter((tf) => NEVER_RECORDED_TYPES.has(effectiveType(tf, choices))).map((tf) => tf.field.fingerprint),
  );
  const all = Object.entries(captured.values);
  const kept = all.filter(([fingerprint]) => !sensitive.has(fingerprint));
  return { values: Object.fromEntries(kept), skipped: captured.skipped + all.length - kept.length };
}

/**
 * What recording a page adds to a profile's own boxes: every recorded value whose field FillWink recognised as one
 * of the profile's types, and which is a valid value for that type. (All recorded values are also kept by field.)
 * When two fields share a type, the later one wins.
 */
export function profileValuesFromRecording(
  fields: readonly TrackedField[],
  choices: SiteChoices | undefined,
  recorded: Readonly<Record<string, string>>,
  ctx: ValidationContext,
): Partial<Record<FieldType, string>> {
  const out: Partial<Record<FieldType, string>> = {};
  for (const tf of fields) {
    const value = recorded[tf.field.fingerprint]?.trim();
    if (!value) continue;
    const type = effectiveType(tf, choices);
    if (isCustomChoice(type) || !PROFILE_TYPE_SET.has(type)) continue;
    if (validateCustomValue(type, value, ctx).valid) out[type] = value;
  }
  return out;
}

/**
 * A readable name for a recorded field's key ("text|n:first_name" -> "first name", "text|l:work email" ->
 * "work email"). The key is built from the field's name, label or placeholder, so this is as good as the page's own.
 */
export function recordedKeyLabel(recordedAs: string): string {
  const { fingerprint } = splitRecordedKey(recordedAs);
  const key = fingerprint.includes('|') ? fingerprint.slice(fingerprint.indexOf('|') + 1) : fingerprint;
  const text = key
    .replace(/^[nlp]:/, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? fingerprint : text;
}
