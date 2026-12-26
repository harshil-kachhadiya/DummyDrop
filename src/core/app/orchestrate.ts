import { decideCheckbox } from '../fill/choices';
import { planFill, summarize, type FieldOutcome, type FillSummary, type TrackedField } from '../fill';
import {
  customValuesForMode,
  generateIdentity,
  hashSeed,
  parseAliasBase,
  Rng,
  type GeneratorOptions,
  type QaMode,
} from '../generators';
import { isCardType, normalize } from '../detection';
import type { TabSession } from '../messaging/tab';
import { learnedFor } from './learn';
import type { Learned } from '../storage/learned';
import { normalizeHost, type CustomField, type Profile, type Settings, type SiteRules } from '../storage/schema';
import { customIdOf, isCustomChoice, type FieldChoice, type FillMode } from '../types';

/** Per-fill override of every type's configured data source. */
export type ModeOverride = 'settings' | FillMode;

/** QA testing: values meant to find bugs ('clear' empties the ticked fields instead). */
export type QaFill = QaMode | 'clear';

export type SiteChoices = Record<string, FieldChoice>;

/** The type to fill a field with: the user's remembered/manual choice beats detection. */
export function effectiveType(tf: TrackedField, choices: SiteChoices | undefined): FieldChoice {
  return choices?.[tf.field.fingerprint] ?? tf.field.detection.type;
}

/** The words of a label or keyword, split the way detection splits them, so "empId" and "emp id" agree. */
const words = (s: string): string => ` ${normalize(s)} `;

/** The user's own field whose keywords appear in this field's label or name, if any. */
export function matchCustomField(tf: TrackedField, customFields: readonly CustomField[]): CustomField | null {
  const { kind, label, name } = tf.field;
  if (kind === 'checkbox' || kind === 'radio') return null;
  const text = words(`${label} ${name ?? ''}`);
  return customFields.find((c) => c.keywords.some((k) => text.includes(words(k)))) ?? null;
}

/**
 * The remembered choices for a site, plus your own fields matched by keyword. A choice you made by hand wins;
 * a remembered choice pointing at a field you have since deleted is ignored.
 */
export function resolveChoices(
  fields: readonly TrackedField[],
  remembered: SiteChoices | undefined,
  customFields: readonly CustomField[],
  learned?: Learned,
): SiteChoices | undefined {
  if (customFields.length === 0 && !remembered && !learned) return remembered;
  const live = new Set(customFields.map((c) => c.id));
  const out: SiteChoices = {};
  for (const [fp, t] of Object.entries(remembered ?? {})) {
    if (!isCustomChoice(t) || live.has(customIdOf(t))) out[fp] = t;
  }
  for (const tf of fields) {
    if (tf.field.fingerprint in out) continue;
    const hit = matchCustomField(tf, customFields);
    if (hit) {
      out[tf.field.fingerprint] = `custom:${hit.id}`;
      continue;
    }
    // Wording you have taught FillWink on other sites settles a field it was unsure about.
    const taught = learnedFor(tf, learned);
    if (taught) out[tf.field.fingerprint] = taught;
  }
  return out;
}

/** Is FillWink allowed to run on this host under the site rules? */
export function isSiteAllowed(rules: SiteRules, host: string): boolean {
  const h = normalizeHost(host);
  // A local file has no host; the browser only lets us in once the user turned on access to files.
  if (h === '') return true;
  const matches = (list: string[]): boolean => list.some((d) => h === d || h.endsWith(`.${d}`));
  return rules.mode === 'allowlist' ? matches(rules.allowlist) : !matches(rules.blocklist);
}

/** Fields ticked by default: confidently detected, not risky, and actually a text/choice target. */
export function isDefaultSelected(tf: TrackedField, choices?: SiteChoices): boolean {
  const { field } = tf;
  if (field.risk || field.skipGuess === 'captcha') return false;
  if (field.kind === 'checkbox' || field.kind === 'radio') return false;
  // A type you set yourself (or one of your own fields matched by keyword) needs no review.
  const chosen = choices?.[field.fingerprint];
  if (chosen !== undefined) return chosen !== 'unknown';
  // Date and time pickers say what they hold, whatever their label.
  if (SELF_DESCRIBING_INPUTS.has(field.inputType) && !field.skipGuess) return true;
  return field.detection.type !== 'unknown' && !field.detection.needsReview;
}

/**
 * The next field a "fill the next field" shortcut should fill: the first one, in page order, that is empty, has a
 * known type (or one of your own, or a guess when guessing is on) and is not a sign-in field, checkbox or radio group. Null when none is left.
 */
export function nextFieldKey(
  fields: readonly TrackedField[],
  choices: SiteChoices | undefined,
  fillUnknown = false,
  recorded?: Record<string, string>,
): string | null {
  for (const tf of fields) {
    const { field } = tf;
    if (choices?.[field.fingerprint] === 'unknown') continue; // you chose "Skip" for it
    if (field.hasValue || field.risk || field.skipGuess === 'captcha') continue;
    if (field.kind === 'checkbox' || field.kind === 'radio') continue;
    // Same rule as "Fill all": a known type, a recorded value, or a guess when the setting allows guessing
    // (never for search boxes or captchas).
    const usable =
      effectiveType(tf, choices) !== 'unknown' ||
      (fillUnknown && !field.skipGuess) ||
      recorded?.[field.fingerprint] !== undefined;
    if (usable) return tf.key;
  }
  return null;
}

/** Drop card fields from a set of keys (used where the one-time card warning cannot be shown). */
export function withoutCardFields(
  fields: readonly TrackedField[],
  keys: ReadonlySet<string>,
  choices: SiteChoices | undefined,
): Set<string> {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return new Set(
    [...keys].filter((k) => {
      const tf = byKey.get(k);
      const t = tf ? effectiveType(tf, choices) : 'unknown';
      return isCustomChoice(t) || !isCardType(t);
    }),
  );
}

/** Controls whose own kind says what to put in them, even when the label is unrecognised. */
const SELF_DESCRIBING_INPUTS = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

/**
 * Keys for "Fill all": every field whose type is known, plus dropdowns, radio groups and
 * date/time pickers. Undetected text fields need a manual choice first.
 */
export function fillAllKeys(
  fields: TrackedField[],
  choices: SiteChoices | undefined,
  fillUnknown: boolean,
  recorded?: Record<string, string>,
): Set<string> {
  const keys = new Set<string>();
  for (const tf of fields) {
    // A captcha is never data, whatever else it looks like.
    if (tf.field.skipGuess === 'captcha') continue;
    // You chose "Skip" for it. (A tick by hand still fills it.)
    if (choices?.[tf.field.fingerprint] === 'unknown') continue;
    const known = effectiveType(tf, choices) !== 'unknown';
    const { kind, inputType } = tf.field;
    // Checkboxes only when their meaning is clear (terms, required, marketing opt-ins).
    const clearCheckbox =
      kind === 'checkbox' &&
      'checked' in decideCheckbox(`${tf.field.label} ${tf.field.name ?? ''}`, Boolean(tf.field.constraints.required));
    // An undetected text/number field can be guessed too, unless the setting says to leave it skipped.
    const guessable = fillUnknown && kind !== 'checkbox' && kind !== 'radio' && !tf.field.skipGuess;
    // A field with a recorded value is always worth filling, however it was detected.
    const hasRecorded = recorded?.[tf.field.fingerprint] !== undefined;
    if (
      known ||
      guessable ||
      hasRecorded ||
      kind === 'select' ||
      kind === 'radio' ||
      clearCheckbox ||
      SELF_DESCRIBING_INPUTS.has(inputType)
    ) {
      keys.add(tf.key);
    }
  }
  return keys;
}

/**
 * The fields the page marks as required (including radio groups and ticked-box terms), ready to tick.
 * Sign-in fields, captchas and search boxes are left out: they are never ticked for you.
 */
export function requiredKeys(fields: TrackedField[]): Set<string> {
  const keys = new Set<string>();
  for (const tf of fields) {
    const { constraints, risk, skipGuess } = tf.field;
    if (constraints.required && !risk && !skipGuess) keys.add(tf.key);
  }
  return keys;
}

export function activeProfile(settings: Settings): Profile | null {
  return settings.profiles.find((p) => p.id === settings.activeProfileId) ?? null;
}

export function generatorOptions(settings: Settings, now = Date.now()): GeneratorOptions {
  const alias =
    settings.emailAlias.enabled && parseAliasBase(settings.emailAlias.address) ? settings.emailAlias.address : '';
  return {
    locale: settings.locale,
    emailDomains: settings.emailDomains,
    password: settings.password,
    ...(alias ? { emailAlias: alias } : {}),
    now,
    fillUnknown: settings.unknownFieldFill !== 'skip',
  };
}

/** Where a type's values come from for this fill. */
export function customValuesFor(
  type: FieldChoice,
  settings: Settings,
  override: ModeOverride,
  profile: Profile | null,
  seed: number,
): string[] | undefined {
  if (isCustomChoice(type)) {
    // One of your own fields: its values in saved order, or shuffled. There is no dummy data to fall back on.
    const own = settings.customFields.find((c) => c.id === customIdOf(type));
    if (!own || own.values.length === 0) return undefined;
    return own.mode === 'randomMine' ? new Rng((seed + hashSeed(type)) >>> 0).shuffle(own.values) : [...own.values];
  }
  if (profile) {
    const v = profile.values[type];
    if (v !== undefined && v !== '') return [v];
  }
  const mode: FillMode = override === 'settings' ? (settings.modes[type] ?? 'dummy') : override;
  const saved = settings.values[type] ?? [];
  // Seeded per type so every field of one type in this fill gets the same order
  // (e.g. a password and its confirmation).
  return customValuesForMode(mode, saved, new Rng((seed + hashSeed(type)) >>> 0));
}

export interface FillParams {
  keys: ReadonlySet<string>;
  /** The user ticked the fields themselves (needed to fill risky ones). */
  explicit: boolean;
  settings: Settings;
  choices: SiteChoices | undefined;
  override?: ModeOverride;
  /** Use the active profile's values ("one-click identity"). */
  useProfile?: boolean;
  /** Exact values for particular fields (a typed verification code). */
  overrides?: ReadonlyMap<string, string[]>;
  /** QA test values instead of normal ones, or 'clear' to empty the fields. */
  qa?: QaFill;
  seed?: number;
  /** Leave the cursor in the field it was in. */
  keepFocus?: boolean;
  /** What the active profile recorded on this site, by field (see recordedForSite). */
  recorded?: Readonly<Record<string, string>>;
}

export interface FillRun {
  outcomes: FieldOutcome[];
  summary: FillSummary;
  /** Any targeted field is a card field (for the one-time warning, checked before). */
  touchedCard: boolean;
}

export function randomSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] as number;
}

/** Do the targeted fields include card details? Used for the one-time warning. */
export function targetsCardFields(
  fields: TrackedField[],
  keys: ReadonlySet<string>,
  choices: SiteChoices | undefined,
): boolean {
  return fields.some((tf) => {
    const t = effectiveType(tf, choices);
    return keys.has(tf.key) && !isCustomChoice(t) && isCardType(t);
  });
}

/** Plan and execute a fill across all frames, returning per-field outcomes and a summary. */
export async function executeFill(session: TabSession, p: FillParams): Promise<FillRun> {
  const fields = session.fields;
  const seed = p.seed ?? randomSeed();
  const opts = generatorOptions(p.settings);
  const identity = generateIdentity(new Rng(seed), opts);
  const profile = p.useProfile ? activeProfile(p.settings) : null;
  const plan = planFill({
    fields,
    keys: p.keys,
    typeOf: (f) => effectiveType(f, p.choices),
    customFor: (t) => customValuesFor(t, p.settings, p.override ?? 'settings', profile, seed),
    ...(p.overrides ? { overrides: p.overrides } : {}),
    // "Dummy data" for this fill means just that.
    ...(p.recorded && p.override !== 'dummy' ? { recordedFor: (tf) => p.recorded?.[tf.field.fingerprint] } : {}),
    explicit: p.explicit,
    identity,
    opts,
    seed,
    requestId: `fill-${seed}`,
    ...(p.qa ? { qa: p.qa } : {}),
    ...(p.keepFocus ? { keepFocus: true } : {}),
  });
  const outcomes = await session.fill(plan);
  return {
    outcomes,
    summary: summarize(outcomes),
    touchedCard: targetsCardFields(fields, p.keys, p.choices),
  };
}

export interface Selection {
  selected: ReadonlySet<string>;
  /** Fields already offered for default-ticking (so an unticked field isn't re-ticked on rescan). */
  seen: ReadonlySet<string>;
}

/**
 * Bring the selection in step with the page: drop vanished fields and tick newly
 * seen confident ones exactly once. Returns the same object when nothing changed.
 */
export function reconcileSelection(prev: Selection, fields: TrackedField[], choices?: SiteChoices): Selection {
  const present = new Set(fields.map((f) => f.key));
  const selected = new Set<string>();
  for (const k of prev.selected) if (present.has(k)) selected.add(k);
  const seen = new Set(prev.seen);
  for (const tf of fields) {
    if (seen.has(tf.key)) continue;
    seen.add(tf.key);
    if (isDefaultSelected(tf, choices)) selected.add(tf.key);
  }
  const same =
    seen.size === prev.seen.size &&
    selected.size === prev.selected.size &&
    [...selected].every((k) => prev.selected.has(k));
  return same ? prev : { selected, seen };
}
