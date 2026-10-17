import type { TrackedField } from '../fill';
import { effectiveType, type SiteChoices } from './orchestrate';

/** Where a verification code can go on this page. */
export interface OtpTargets {
  /** Keys of the fields, in page order. */
  keys: string[];
  /** One character per box (true) or the whole code in one field (false). */
  split: boolean;
}

const BOX_KINDS = new Set(['text', 'tel', 'number', 'password']);
const MIN_BOXES = 4;
const MAX_BOXES = 8;

/**
 * Finds where a code can be typed: a run of single-character boxes (the common "6 little squares" design), or
 * fields recognised as a one-time code. Null when the page has neither.
 */
export function otpTargets(fields: readonly TrackedField[], choices: SiteChoices | undefined): OtpTargets | null {
  let run: TrackedField[] = [];
  const flush = (): OtpTargets | null =>
    run.length >= MIN_BOXES && run.length <= MAX_BOXES ? { keys: run.map((f) => f.key), split: true } : null;
  for (const tf of fields) {
    const { field } = tf;
    const isBox =
      field.kind === 'text' && BOX_KINDS.has(field.inputType) && field.constraints.maxLength === 1 && !field.options;
    if (isBox && (run.length === 0 || run[0]?.frameId === tf.frameId)) run.push(tf);
    else {
      const found = flush();
      if (found) return found;
      run = isBox ? [tf] : [];
    }
  }
  const boxes = flush();
  if (boxes) return boxes;

  const single = fields.filter((tf) => tf.field.kind !== 'checkbox' && effectiveType(tf, choices) === 'otp');
  return single.length > 0 ? { keys: single.map((f) => f.key), split: false } : null;
}

/** What was typed, reduced to the characters of a code (spaces and dashes are how people paste codes). */
export const cleanCode = (typed: string): string => typed.replace(/[\s-]+/g, '');

/** Per-field values for a code, or a message that says what is wrong. */
export function codeValues(
  code: string,
  targets: OtpTargets,
): { ok: true; values: Map<string, string[]> } | { ok: false; message: string } {
  const c = cleanCode(code);
  if (c === '') return { ok: false, message: 'Type or paste the code first.' };
  if (!/^[A-Za-z0-9]+$/.test(c)) return { ok: false, message: 'A code has only letters and numbers.' };
  if (targets.split) {
    if (c.length !== targets.keys.length) {
      return {
        ok: false,
        message: `This page has ${targets.keys.length} boxes, but the code has ${c.length} characters.`,
      };
    }
    return { ok: true, values: new Map(targets.keys.map((k, i) => [k, [c.charAt(i)]])) };
  }
  return { ok: true, values: new Map(targets.keys.map((k) => [k, [c]])) };
}
