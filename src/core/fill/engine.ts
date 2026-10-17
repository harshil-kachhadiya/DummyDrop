import { hashSeed, produceValue, Rng } from '../generators';
import type { FieldScanner } from '../scanner/scanner';
import type { ScannedField } from '../scanner/types';
import { restore, writeChecked, writeEditable, writeRadio, writeSelect, writeText, type Snapshot } from './apply';
import { decideCheckbox, pickOption, pickRadio } from './choices';
import type { FillItem, FillRequest, FillResult } from './types';

const RISK_REASON: Record<'banking' | 'login', string> = {
  banking: 'Looks like a real banking sign-in field. Tick it yourself to fill it',
  login: 'Looks like a real login field. Tick it yourself to fill it',
};

const skip = (id: string, reason: string): FillResult => ({ id, status: 'skipped', reason });
const done = (id: string): FillResult => ({ id, status: 'filled' });

/**
 * Applies a fill request to the fields of one frame and remembers how to undo
 * it. Never submits a form: a capture-phase guard swallows any `submit`
 * event a page handler might trigger while values are being written.
 */
export class FillEngine {
  private undoStack: Snapshot[] = [];

  constructor(private readonly scanner: FieldScanner) {}

  get undoCount(): number {
    return this.undoStack.length;
  }

  fill(req: FillRequest): FillResult[] {
    // Refresh so constraints, visibility and ids reflect the page right now.
    this.scanner.scan();
    const unguard = this.guardSubmit();
    const snapshots: Snapshot[] = [];
    const results: FillResult[] = [];
    try {
      for (const item of req.items) {
        try {
          results.push(this.fillOne(item, req, snapshots));
        } catch {
          results.push(skip(item.id, 'The page blocked this field from being filled'));
        }
      }
    } finally {
      unguard();
    }
    // Only the latest fill that changed something is undoable.
    if (snapshots.length > 0) this.undoStack = snapshots;
    return results;
  }

  /** Restore the previous values of the last fill. Returns how many fields were restored. */
  undoLast(): number {
    const stack = this.undoStack;
    this.undoStack = [];
    let restored = 0;
    // Reverse order so a field touched twice ends at its original value.
    for (const snap of [...stack].reverse()) {
      try {
        if (restore(snap)) restored++;
      } catch {
        /* element misbehaved: keep restoring the rest */
      }
    }
    return restored;
  }

  // ---- one field ----

  private fillOne(item: FillItem, req: FillRequest, snaps: Snapshot[]): FillResult {
    const entry = this.scanner.entryFor(item.id);
    if (!entry || entry.elements.some((e) => !e.isConnected)) {
      return skip(item.id, 'This field is no longer on the page');
    }
    const { field, elements } = entry;
    if (field.risk && !item.explicit) return skip(item.id, RISK_REASON[field.risk]);

    const rng = new Rng((req.seed + hashSeed(item.id)) >>> 0);
    switch (field.kind) {
      case 'select':
        return this.fillSelect(item, field, elements[0] as HTMLSelectElement, req, rng, snaps);
      case 'radio':
        return this.fillRadio(item, field, elements as HTMLInputElement[], rng, snaps);
      case 'checkbox':
        return this.fillCheckbox(item, field, elements[0] as HTMLInputElement, snaps);
      default:
        return this.fillText(item, field, elements[0] as HTMLElement, req, rng, snaps);
    }
  }

  private fillText(
    item: FillItem,
    field: ScannedField,
    el: HTMLElement,
    req: FillRequest,
    rng: Rng,
    snaps: Snapshot[],
  ): FillResult {
    const produced = produceValue(
      {
        type: item.type,
        inputType: field.inputType,
        constraints: field.constraints,
        ...(field.dateFormat ? { dateFormat: field.dateFormat } : {}),
        ...(field.timeFormat ? { timeFormat: field.timeFormat } : {}),
      },
      { identity: req.identity, rng, opts: req.opts },
      item.custom,
    );
    if (!produced.ok) return skip(item.id, produced.reason);
    const value = produced.value;

    if (field.kind === 'contenteditable') {
      const snap = writeEditable(el, value);
      if ((el.textContent ?? '').trim() === '') {
        restore(snap);
        return skip(item.id, 'The page cleared the value, so it was left as it was');
      }
      snaps.push(snap);
      return done(item.id);
    }

    const input = el as HTMLInputElement | HTMLTextAreaElement;
    const snap = writeText(input, value);
    // A page that resets controlled inputs leaves nothing behind: never report that as filled.
    if (input.value === '') {
      restore(snap);
      return skip(item.id, 'The page cleared the value, so it was left as it was');
    }
    // The browser's own constraint validation is the final word on validity.
    if (input.validity && !input.validity.valid && !input.validity.customError) {
      restore(snap);
      return skip(item.id, `The browser rejected the value (${input.validationMessage || 'invalid'})`);
    }
    snaps.push(snap);
    return done(item.id);
  }

  private fillSelect(
    item: FillItem,
    field: ScannedField,
    el: HTMLSelectElement,
    req: FillRequest,
    rng: Rng,
    snaps: Snapshot[],
  ): FillResult {
    const pick = pickOption(
      field.options ?? [],
      item.type === 'custom' ? 'unknown' : item.type,
      req.identity,
      rng,
      item.custom,
    );
    if ('reason' in pick) return skip(item.id, pick.reason);
    snaps.push(writeSelect(el, pick.index));
    return done(item.id);
  }

  private fillRadio(
    item: FillItem,
    field: ScannedField,
    radios: HTMLInputElement[],
    rng: Rng,
    snaps: Snapshot[],
  ): FillResult {
    const pick = pickRadio(field.options ?? [], rng, item.custom);
    if ('reason' in pick) return skip(item.id, pick.reason);
    const choice = radios[pick.index];
    if (!choice) return skip(item.id, 'This option is no longer on the page');
    snaps.push(writeRadio(radios, choice));
    return done(item.id);
  }

  private fillCheckbox(item: FillItem, field: ScannedField, el: HTMLInputElement, snaps: Snapshot[]): FillResult {
    const decision = decideCheckbox(`${field.label} ${field.name ?? ''}`, Boolean(field.constraints.required));
    if ('reason' in decision) return skip(item.id, decision.reason);
    snaps.push(writeChecked(el, decision.checked));
    return done(item.id);
  }

  // ---- safety ----

  /** Block `submit` events (capture phase) while filling and for one tick after. */
  private guardSubmit(): () => void {
    const doc = this.scanner.document;
    const block = (e: Event): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    doc.addEventListener('submit', block, true);
    return () => {
      // Async handlers reacting to our change events run on the next tick.
      setTimeout(() => doc.removeEventListener('submit', block, true), 0);
    };
  }
}
