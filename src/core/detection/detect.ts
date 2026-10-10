import type { FieldType } from '../types';
import {
  AUTOCOMPLETE,
  INPUT_TYPE_HINTS,
  OPTION_HINTS,
  PATTERN_SHAPES,
  PLACEHOLDER_SHAPES,
  RULES,
} from './rules';
import { normalize, type Candidate, type Detection, type Signals } from './signals';

/** How much we trust each source of text. */
const SOURCE_WEIGHT = {
  name: 0.85,
  id: 0.8,
  label: 0.92,
  ariaLabel: 0.82,
  placeholder: 0.6,
  nearby: 0.35,
} as const;

type TextSource = keyof typeof SOURCE_WEIGHT;

/** Below this score the type is reported as 'unknown'. */
const MIN_SCORE = 0.42;
/** Below this confidence the UI should ask the user to confirm the type. */
const REVIEW_BELOW = 0.62;

const RULE_TYPES = Object.keys(RULES) as FieldType[];

/** Parse the first recognised token of an `autocomplete` value ("shipping given-name"). */
function autocompleteType(value: string | undefined): FieldType | null {
  if (!value) return null;
  for (const token of value.toLowerCase().split(/\s+/).reverse()) {
    const t = AUTOCOMPLETE[token];
    if (t !== undefined) return t === 'unknown' ? null : t;
  }
  return null;
}

/**
 * Score every field type from the available signals and pick the best.
 * Each source contributes at most one hit per type (its strongest); hits from
 * different sources combine as independent evidence (noisy-OR).
 */
export function detectFieldType(sig: Signals): Detection {
  const evidence = new Map<FieldType, number[]>();
  const add = (type: FieldType, weight: number): void => {
    const list = evidence.get(type);
    if (list) list.push(weight);
    else evidence.set(type, [weight]);
  };

  const ac = autocompleteType(sig.autocomplete);
  if (ac) add(ac, 1);

  const hint = INPUT_TYPE_HINTS[sig.inputType];
  if (hint) add(hint[0], hint[1]);

  const texts: [TextSource, string][] = [
    ['name', normalize(sig.name)],
    ['id', normalize(sig.id)],
    ['label', normalize(sig.label)],
    ['ariaLabel', normalize(sig.ariaLabel)],
    ['placeholder', normalize(sig.placeholder)],
    ['nearby', normalize(sig.nearby)],
  ];
  // With no <label>/aria-label at all, adjacent text (e.g. the table cell to the
  // left) is often the only description, so trust it more (still flagged for review).
  const unlabeled = !sig.label && !sig.ariaLabel;
  for (const [source, text] of texts) {
    if (!text) continue;
    const sourceWeight = source === 'nearby' && unlabeled ? 0.5 : SOURCE_WEIGHT[source];
    for (const type of RULE_TYPES) {
      let best = 0;
      for (const pat of RULES[type] ?? []) {
        if (pat.s > best && pat.re.test(text) && !(pat.unless && pat.unless.test(text))) best = pat.s;
      }
      if (best > 0) add(type, best * sourceWeight);
    }
  }

  if (sig.placeholder) {
    for (const [re, type, s] of PLACEHOLDER_SHAPES) if (re.test(sig.placeholder.trim())) add(type, s);
  }
  if (sig.pattern) {
    for (const [re, type, s] of PATTERN_SHAPES) if (re.test(sig.pattern)) add(type, s);
  }
  if (sig.optionsText) {
    const opts = sig.optionsText.toLowerCase();
    for (const [re, type, s] of OPTION_HINTS) if (re.test(opts)) add(type, s);
  }
  // Free-text containers default to long text when nothing better is found.
  if (sig.inputType === 'textarea' || sig.inputType === 'contenteditable') add('longText', 0.5);

  const scored: Candidate[] = [...evidence.entries()]
    .map(([type, weights]) => ({
      type,
      score: 1 - weights.reduce((acc, w) => acc * (1 - Math.min(w, 0.99)), 1),
    }))
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  if (!top || top.score < MIN_SCORE) {
    return { type: 'unknown', confidence: top ? top.score : 0, needsReview: true, alternatives: scored };
  }
  const second = scored[1]?.score ?? 0;
  // A close runner-up lowers confidence: the field is ambiguous.
  const confidence = Math.max(0, Math.min(1, top.score - 0.5 * second));
  return {
    type: top.type,
    confidence,
    needsReview: confidence < REVIEW_BELOW,
    alternatives: scored.slice(1),
  };
}
