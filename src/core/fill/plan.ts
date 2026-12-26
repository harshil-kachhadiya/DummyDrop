import type { GeneratorOptions, Identity, QaMode } from '../generators';
import type { ScannedField } from '../scanner/types';
import { isCustomChoice, type FieldChoice } from '../types';
import type { FillItem, FillRequest, FillResult } from './types';

/** A scanned field plus the frame it lives in. `key` is unique across frames. */
export interface TrackedField {
  key: string;
  frameId: number;
  field: ScannedField;
}

export const fieldKey = (frameId: number, id: string): string => `${frameId}:${id}`;

export interface PlanInput {
  fields: TrackedField[];
  /** Keys to fill. */
  keys: ReadonlySet<string>;
  /** Final type per key (after manual override / remembered choice). */
  typeOf: (f: TrackedField) => FieldChoice;
  /** Saved custom values for a type, already ordered for this fill (undefined = dummy data). */
  customFor: (type: FieldChoice) => string[] | undefined;
  /** Exact values for particular fields (a typed verification code); these win over everything else. */
  overrides?: ReadonlyMap<string, string[]>;
  /** A value recorded from a real fill for this exact field, if any; wins over saved values and dummy data. */
  recordedFor?: (f: TrackedField) => string | undefined;
  /** true when the user ticked the fields themselves ("Fill selected"). */
  explicit: boolean;
  identity: Identity;
  opts: GeneratorOptions;
  seed: number;
  requestId: string;
  /** QA testing: use test values instead of saved or recorded ones, or 'clear' the fields. */
  qa?: QaMode | 'clear';
  keepFocus?: boolean;
}

/** One FillRequest per frame, items in page order. */
export function planFill(input: PlanInput): Map<number, FillRequest> {
  const out = new Map<number, FillRequest>();
  for (const tf of input.fields) {
    if (!input.keys.has(tf.key)) continue;
    const type = input.typeOf(tf);
    const exact = input.overrides?.get(tf.key);
    const recorded = input.recordedFor?.(tf);
    // QA test data never uses saved or recorded values: the point is to put in something else.
    const custom = exact ?? (input.qa ? undefined : recorded !== undefined ? [recorded] : input.customFor(type));
    const item: FillItem = {
      id: tf.field.id,
      type: exact ? 'otp' : isCustomChoice(type) ? 'custom' : type,
      explicit: input.explicit,
      ...(custom ? { custom } : {}),
    };
    let req = out.get(tf.frameId);
    if (!req) {
      req = {
        requestId: input.requestId,
        seed: input.seed,
        identity: input.identity,
        opts: input.opts,
        items: [],
        ...(input.qa ? { qa: input.qa } : {}),
        ...(input.keepFocus ? { keepFocus: true } : {}),
      };
      out.set(tf.frameId, req);
    }
    req.items.push(item);
  }
  return out;
}

export interface FieldOutcome {
  key: string;
  label: string;
  status: 'filled' | 'skipped';
  reason?: string;
}

export interface FillSummary {
  filled: number;
  total: number;
  skipped: { label: string; reason: string }[];
  /** "Filled 7 of 9" */
  headline: string;
  /** "2 skipped: Field allows only 5 characters..." or '' */
  detail: string;
  tone: 'success' | 'partial' | 'none';
}

/** Turn per-field outcomes into the "Filled 7 of 9, 2 skipped: reason" message. */
export function summarize(outcomes: FieldOutcome[]): FillSummary {
  const filled = outcomes.filter((o) => o.status === 'filled').length;
  const skipped = outcomes
    .filter((o) => o.status === 'skipped')
    .map((o) => ({ label: o.label, reason: o.reason ?? 'Skipped' }));
  const total = outcomes.length;
  const reasons = [...new Set(skipped.map((s) => s.reason))];
  let detail = '';
  if (skipped.length > 0) {
    detail =
      reasons.length === 1
        ? `${skipped.length} skipped: ${reasons[0]}`
        : `${skipped.length} skipped for different reasons`;
  }
  return {
    filled,
    total,
    skipped,
    headline: total === 0 ? 'Nothing to fill' : `Filled ${filled} of ${total}`,
    detail,
    tone: filled === 0 ? 'none' : skipped.length > 0 ? 'partial' : 'success',
  };
}

export function outcomesFrom(fields: TrackedField[], frameId: number, results: FillResult[]): FieldOutcome[] {
  return results.map((r) => {
    const tf = fields.find((f) => f.frameId === frameId && f.field.id === r.id);
    return {
      key: fieldKey(frameId, r.id),
      label: tf?.field.label ?? 'Field',
      status: r.status,
      ...(r.reason ? { reason: r.reason } : {}),
    };
  });
}
