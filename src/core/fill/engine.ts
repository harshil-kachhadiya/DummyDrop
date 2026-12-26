import { hashSeed, produceQaValue, produceValue, Rng, sharedPassword } from '../generators';
import { collectRoots } from '../scanner/dom';
import type { FieldScanner } from '../scanner/scanner';
import type { ScannedField } from '../scanner/types';
import {
  clearRadio,
  restore,
  writeChecked,
  writeEditable,
  writeRadio,
  writeSelect,
  writeText,
  type Snapshot,
} from './apply';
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
  /** The password that suits all password boxes of this frame, for the fill in progress. */
  private password: string | undefined;

  constructor(private readonly scanner: FieldScanner) {}

  get undoCount(): number {
    return this.undoStack.length;
  }

  fill(req: FillRequest): FillResult[] {
    // Refresh so constraints, visibility and ids reflect the page right now.
    const fields = this.scanner.scan();
    this.password = this.commonPassword(fields, req);
    const active = req.keepFocus ? this.scanner.activeElement() : null;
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
      active?.focus({ preventScroll: true });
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

  /** Judged over every password box of the page, so filling them one at a time gives the same password too. */
  private commonPassword(fields: readonly ScannedField[], req: FillRequest): string | undefined {
    const asked = new Set(req.items.filter((i) => i.type === 'password').map((i) => i.id));
    if (asked.size === 0 || req.qa) return undefined;
    const boxes = fields.filter((f) => asked.has(f.id) || (f.detection.type === 'password' && !f.risk));
    return sharedPassword(
      boxes.map((f) => f.constraints),
      { identity: req.identity, rng: new Rng(req.seed), opts: req.opts },
    );
  }

  // ---- one field ----

  private fillOne(item: FillItem, req: FillRequest, snaps: Snapshot[]): FillResult {
    const entry = this.scanner.entryFor(item.id);
    if (!entry || entry.elements.some((e) => !e.isConnected)) {
      return skip(item.id, 'This field is no longer on the page');
    }
    const { field, elements } = entry;
    if (field.risk && !item.explicit) return skip(item.id, RISK_REASON[field.risk]);

    if (req.qa === 'clear') return this.clearOne(item, field, elements, snaps);
    const rng = new Rng((req.seed + hashSeed(item.id)) >>> 0);
    switch (field.kind) {
      case 'select':
        return this.fillSelect(item, field, elements[0] as HTMLSelectElement, req, rng, snaps);
      case 'radio':
        return this.fillRadio(item, field, elements as HTMLInputElement[], req, rng, snaps);
      case 'checkbox':
        return this.fillCheckbox(item, field, elements[0] as HTMLInputElement, req, snaps);
      default:
        return this.fillText(item, field, elements[0] as HTMLElement, req, rng, snaps);
    }
  }

  /** Empty a field (QA "clear"). Undo puts the old value back. */
  private clearOne(item: FillItem, field: ScannedField, elements: HTMLElement[], snaps: Snapshot[]): FillResult {
    const first = elements[0] as HTMLElement;
    switch (field.kind) {
      case 'select': {
        const empty = (field.options ?? []).findIndex((o) => o.placeholder);
        if (empty < 0) return skip(item.id, 'This dropdown has no empty option to go back to');
        snaps.push(writeSelect(first as HTMLSelectElement, empty));
        return done(item.id);
      }
      case 'radio': {
        const radios = elements as HTMLInputElement[];
        if (!radios.some((r) => r.checked)) return skip(item.id, 'Already empty');
        snaps.push(clearRadio(radios));
        return done(item.id);
      }
      case 'checkbox': {
        if (!(first as HTMLInputElement).checked) return skip(item.id, 'Already empty');
        snaps.push(writeChecked(first as HTMLInputElement, false));
        return done(item.id);
      }
      case 'contenteditable': {
        if ((first.textContent ?? '') === '') return skip(item.id, 'Already empty');
        snaps.push(writeEditable(first, ''));
        return done(item.id);
      }
      default: {
        const input = first as HTMLInputElement | HTMLTextAreaElement;
        if (input.value === '') return skip(item.id, 'Already empty');
        snaps.push(writeText(input, '', 'deleteContent'));
        return done(item.id);
      }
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
    const spec = {
      type: item.type,
      inputType: field.inputType,
      constraints: field.constraints,
      ...(field.dateFormat ? { dateFormat: field.dateFormat } : {}),
      ...(field.timeFormat ? { timeFormat: field.timeFormat } : {}),
      ...(field.part ? { part: field.part } : {}),
      ...(field.longYear ? { longYear: true } : {}),
      ...(field.gradeMax ? { gradeMax: field.gradeMax } : {}),
    };
    const ctx = {
      identity: req.identity,
      rng,
      opts: req.opts,
      ...(this.password !== undefined ? { password: this.password } : {}),
    };
    const qa = req.qa && req.qa !== 'clear' ? req.qa : null;
    const produced = qa ? produceQaValue(spec, qa, ctx) : produceValue(spec, ctx, item.custom);
    if (!produced.ok) return skip(item.id, produced.reason);
    const value = produced.value;

    if (field.kind === 'contenteditable') {
      const snap = writeEditable(el, value);
      if ((el.textContent ?? '').trim() === '' && (!qa || (el.textContent ?? '') === '')) {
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
    // (QA test data is meant to be refused by validation, so it is not judged by it.)
    if (!qa && input.validity && !input.validity.valid && !input.validity.customError) {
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
    if (req.qa && req.qa !== 'clear') {
      const options = field.options ?? [];
      if (req.qa === 'invalid') {
        const empty = options.findIndex((o) => o.placeholder);
        if (empty < 0) return skip(item.id, 'This dropdown has no empty option to test with');
        snaps.push(writeSelect(el, empty));
        return done(item.id);
      }
      const last = options
        .map((o, i) => ({ o, i }))
        .filter((x) => !x.o.placeholder)
        .pop();
      if (!last) return skip(item.id, 'This dropdown has no selectable options');
      snaps.push(writeSelect(el, last.i));
      return done(item.id);
    }
    const pick = pickOption(
      field.options ?? [],
      item.type === 'custom' ? 'unknown' : item.type,
      req.identity,
      rng,
      item.custom,
      field.part,
    );
    if ('reason' in pick) return skip(item.id, pick.reason);
    snaps.push(writeSelect(el, pick.index));
    return done(item.id);
  }

  private fillRadio(
    item: FillItem,
    field: ScannedField,
    radios: HTMLInputElement[],
    req: FillRequest,
    rng: Rng,
    snaps: Snapshot[],
  ): FillResult {
    if (req.qa && req.qa !== 'clear') {
      if (req.qa === 'invalid') return skip(item.id, 'A group of radio buttons has no invalid choice');
      const lastRadio = radios[radios.length - 1];
      if (!lastRadio) return skip(item.id, 'This option is no longer on the page');
      snaps.push(writeRadio(radios, lastRadio));
      return done(item.id);
    }
    const pick = pickRadio(field.options ?? [], rng, item.custom, req.identity);
    if ('reason' in pick) return skip(item.id, pick.reason);
    const choice = radios[pick.index];
    if (!choice) return skip(item.id, 'This option is no longer on the page');
    snaps.push(writeRadio(radios, choice));
    return done(item.id);
  }

  private fillCheckbox(
    item: FillItem,
    field: ScannedField,
    el: HTMLInputElement,
    req: FillRequest,
    snaps: Snapshot[],
  ): FillResult {
    // QA "invalid": leave the box unticked, to see that a required one is enforced.
    if (req.qa === 'invalid') {
      snaps.push(writeChecked(el, false));
      return done(item.id);
    }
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
    // A submit inside a shadow root never reaches the document, so every root gets its own guard.
    const roots = collectRoots(doc);
    for (const root of roots) root.addEventListener('submit', block, true);
    return () => {
      // Async handlers reacting to our change events run on the next tick.
      setTimeout(() => {
        for (const root of roots) root.removeEventListener('submit', block, true);
      }, 0);
    };
  }
}
