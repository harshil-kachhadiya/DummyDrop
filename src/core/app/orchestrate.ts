import { decideCheckbox } from '../fill/choices';
import { planFill, summarize, type FieldOutcome, type FillSummary, type TrackedField } from '../fill';
import { customValuesForMode, generateIdentity, hashSeed, Rng, type GeneratorOptions } from '../generators';
import { isCardType } from '../detection';
import type { TabSession } from '../messaging/tab';
import { normalizeHost, type Profile, type Settings, type SiteRules } from '../storage/schema';
import type { FieldType, FillMode } from '../types';

/** Per-fill override of every type's configured data source. */
export type ModeOverride = 'settings' | FillMode;

export type SiteChoices = Record<string, FieldType>;

/** The type to fill a field with: the user's remembered/manual choice beats detection. */
export function effectiveType(tf: TrackedField, choices: SiteChoices | undefined): FieldType {
  return choices?.[tf.field.fingerprint] ?? tf.field.detection.type;
}

/** Is DummyDrop allowed to run on this host under the site rules? */
export function isSiteAllowed(rules: SiteRules, host: string): boolean {
  const h = normalizeHost(host);
  const matches = (list: string[]): boolean => list.some((d) => h === d || h.endsWith(`.${d}`));
  return rules.mode === 'allowlist' ? matches(rules.allowlist) : !matches(rules.blocklist);
}

/** Fields ticked by default: confidently detected, not risky, and actually a text/choice target. */
export function isDefaultSelected(tf: TrackedField): boolean {
  const { field } = tf;
  if (field.risk) return false;
  if (field.kind === 'checkbox' || field.kind === 'radio') return false;
  return field.detection.type !== 'unknown' && !field.detection.needsReview;
}

/** Controls whose own kind says what to put in them, even when the label is unrecognised. */
const SELF_DESCRIBING_INPUTS = new Set(['date', 'time', 'datetime-local', 'month']);

/**
 * Keys for "Fill all": every field whose type is known, plus dropdowns, radio groups and
 * date/time pickers. Undetected text fields need a manual choice first.
 */
export function fillAllKeys(fields: TrackedField[], choices: SiteChoices | undefined): Set<string> {
  const keys = new Set<string>();
  for (const tf of fields) {
    const known = effectiveType(tf, choices) !== 'unknown';
    const { kind, inputType } = tf.field;
    // Checkboxes only when their meaning is clear (terms, required, marketing opt-ins).
    const clearCheckbox =
      kind === 'checkbox' &&
      'checked' in decideCheckbox(`${tf.field.label} ${tf.field.name ?? ''}`, Boolean(tf.field.constraints.required));
    if (known || kind === 'select' || kind === 'radio' || clearCheckbox || SELF_DESCRIBING_INPUTS.has(inputType)) {
      keys.add(tf.key);
    }
  }
  return keys;
}

export function activeProfile(settings: Settings): Profile | null {
  return settings.profiles.find((p) => p.id === settings.activeProfileId) ?? null;
}

export function generatorOptions(settings: Settings, now = Date.now()): GeneratorOptions {
  return { locale: settings.locale, emailDomains: settings.emailDomains, password: settings.password, now };
}

/** Where a type's values come from for this fill. */
export function customValuesFor(
  type: FieldType,
  settings: Settings,
  override: ModeOverride,
  profile: Profile | null,
  seed: number,
): string[] | undefined {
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
  seed?: number;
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
  return fields.some((tf) => keys.has(tf.key) && isCardType(effectiveType(tf, choices)));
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
    explicit: p.explicit,
    identity,
    opts,
    seed,
    requestId: `fill-${seed}`,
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
export function reconcileSelection(prev: Selection, fields: TrackedField[]): Selection {
  const present = new Set(fields.map((f) => f.key));
  const selected = new Set<string>();
  for (const k of prev.selected) if (present.has(k)) selected.add(k);
  const seen = new Set(prev.seen);
  for (const tf of fields) {
    if (seen.has(tf.key)) continue;
    seen.add(tf.key);
    if (isDefaultSelected(tf)) selected.add(tf.key);
  }
  const same =
    seen.size === prev.seen.size &&
    selected.size === prev.selected.size &&
    [...selected].every((k) => prev.selected.has(k));
  return same ? prev : { selected, seen };
}
