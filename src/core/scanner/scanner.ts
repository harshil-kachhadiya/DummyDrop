import { assessRisk, detectFieldType, normalize } from '../detection';
import { DATE_TYPES, NUMERIC_TYPES } from '../fieldKinds';
import { detectDateFormat, detectTimeFormat } from '../generators/dates';
import { assignPart, joinParts } from './parts';
import {
  blockedFrameOrigins,
  collectControls,
  collectRoots,
  isFillable,
  labelText,
  nearbyText,
  readConstraints,
  readSelectOptions,
  readSignals,
  type Control,
} from './dom';
import type { ControlKind, FieldOption, ScannedField } from './types';

export interface ScannerOptions {
  /** Use real layout (rects) to reject invisible/off-screen controls. Off only in jsdom tests. */
  checkLayout?: boolean;
  /** Debounce for the MutationObserver, ms. */
  debounceMs?: number;
}

interface Entry {
  field: ScannedField;
  /** One element, or every radio of a group. */
  elements: HTMLElement[];
}

/**
 * Scans one document (not descending into iframes: each frame runs its own
 * scanner) including open shadow roots, and keeps watching for new fields.
 */
const TRAP =
  /\bhoney ?pot\b|\b(leave|keep) (this|it)( field| box| input)? (blank|empty)\b|\bif you('re| are) (a )?human\b|\bprove your humanity\b|\b(do not|don't) (fill|enter anything)( in| out)?( this| in this)?( field)?\b/;

/** Search boxes and captchas are never worth guessing a value for. */
function neverGuess(
  el: Element,
  inputType: string,
  signals: { label?: string; ariaLabel?: string; placeholder?: string; name?: string; id?: string },
): 'search' | 'captcha' | null {
  const text = [signals.label, signals.ariaLabel, signals.placeholder, signals.name, signals.id, el.className]
    .filter((x): x is string => typeof x === 'string')
    .join(' ')
    .toLowerCase();
  if (/captcha/.test(text)) return 'captcha';
  // A trap for robots: a person is told to leave it empty.
  if (TRAP.test(text.replace(/\s+/g, ' '))) return 'captcha';
  if (
    inputType === 'search' ||
    el.closest('[role="search"]') !== null ||
    /\b(search|query|keywords?)\b/.test(text.replace(/[_-]+/g, ' '))
  ) {
    return 'search';
  }
  return null;
}

/** The text of the elements an input points at with aria-describedby (hints and error messages). */
function describedBy(el: Element): string | undefined {
  const text = (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? undefined : text.slice(0, 200);
}

export class FieldScanner {
  private readonly doc: Document;
  private readonly checkLayout: boolean;
  private readonly debounceMs: number;
  private readonly ids = new WeakMap<Element, string>();
  private readonly observed = new WeakSet<Node>();
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private counter = 0;
  /** Makes ids unique per scanner (per page load), so keys can't collide across pages or tabs. */
  private readonly idPrefix = Math.random().toString(36).slice(2, 7);
  private readonly ignoredHosts = new Set<Element>();
  /** Inputs that have been password boxes: still secret after the page's "show password" turns them into text. */
  private readonly secret = new WeakSet<Element>();
  /** Numbers for forms and shadow roots, to tell radio groups with the same name apart. */
  private readonly groupIds = new WeakMap<object, number>();
  private groupCounter = 0;

  constructor(doc: Document, opts: ScannerOptions = {}) {
    this.doc = doc;
    this.checkLayout = opts.checkLayout ?? true;
    this.debounceMs = opts.debounceMs ?? 200;
  }

  get document(): Document {
    return this.doc;
  }

  /** Mark an element (our highlight host) whose mutations must not trigger rescans. */
  ignore(host: Element): void {
    this.ignoredHosts.add(host);
  }

  /** Notified (debounced) when the set of fields may have changed. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    this.startObserving();
    return () => this.listeners.delete(cb);
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }

  /** Cross-origin iframes this frame cannot look into (see blockedFrameOrigins). */
  blockedFrames(): string[] {
    return blockedFrameOrigins(this.doc, this.checkLayout);
  }

  /** The last-scanned description and element(s) for a field id. */
  entryFor(id: string): { field: ScannedField; elements: HTMLElement[] } | undefined {
    return this.entries.get(id);
  }

  elementsFor(id: string): HTMLElement[] {
    return this.entries.get(id)?.elements ?? [];
  }

  /**
   * Fields whose value must never be recorded: passwords and PINs, anything that looks like a sign-in, card number, expiry
   * or security code, and one-time codes. Recording is for ordinary form details.
   */
  isSensitive(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    const { field, elements } = entry;
    const { type } = field.detection;
    const words = normalize(`${field.label} ${field.name ?? ''}`);
    return (
      field.inputType === 'password' ||
      elements.some((e) => this.secret.has(e)) ||
      field.risk !== null ||
      ['password', 'pin', 'securityAnswer', 'cardNumber', 'cardExpiry', 'cvv', 'otp'].includes(type) ||
      (type !== 'pincode' && /\b(pin|[mt]pin|pass ?words?|pass ?codes?)\b/.test(words))
    );
  }

  /** The field's current value, for recording what the user typed/picked. Sensitive fields are never read. */
  readValue(id: string): string | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const { field, elements } = entry;
    if (this.isSensitive(id)) return null;
    switch (field.kind) {
      case 'checkbox':
        // A box is never filled from a recorded value (its meaning decides), so recording it would only be noise.
        return null;
      case 'radio': {
        const checked = elements.find((e) => (e as HTMLInputElement).checked) as HTMLInputElement | undefined;
        return checked ? (field.options?.find((o) => o.value === checked.value)?.label ?? checked.value) : null;
      }
      case 'select': {
        const el = elements[0] as HTMLSelectElement;
        const opt = field.options?.find((o) => o.value === el.value);
        return opt && !opt.placeholder ? opt.label : null;
      }
      case 'contenteditable':
        return ((elements[0] as HTMLElement).textContent ?? '').trim() || null;
      default:
        return (elements[0] as HTMLInputElement | HTMLTextAreaElement).value || null;
    }
  }

  /** The element with the cursor, looking inside open shadow roots. Null when the focus is in another frame. */
  activeElement(): HTMLElement | null {
    // A frame remembers its last focused element after the focus moves to another frame.
    if (!this.doc.hasFocus()) return null;
    let el = this.doc.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el as HTMLElement | null;
  }

  /** Id of the field the cursor is in, if it is a field FillWink can fill. */
  focusedId(): string | null {
    const el = this.activeElement();
    if (!el) return null;
    for (const [id, e] of this.entries) if (e.elements.some((x) => x.contains(el))) return id;
    return null;
  }

  /** Field id for an element inside (or the label of) a known control. */
  idForElement(el: Element | null): string | null {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const id = this.ids.get(node);
      if (id && this.entries.has(id)) return id;
      if (node.tagName === 'LABEL') {
        const target = (node as HTMLLabelElement).control;
        const tid = target ? this.ids.get(target) : undefined;
        if (tid && this.entries.has(tid)) return tid;
      }
    }
    // Radio group members map to the group's id.
    for (const [id, e] of this.entries) if (el && e.elements.includes(el as HTMLElement)) return id;
    return null;
  }

  scan(): ScannedField[] {
    const next = new Map<string, Entry>();
    const controls = collectControls(this.doc).filter((c) => isFillable(c, this.checkLayout));
    const radioGroups = new Map<string, HTMLInputElement[]>();

    for (const el of controls) {
      const input = el as HTMLInputElement;
      if (el.tagName === 'INPUT' && input.type === 'radio') {
        const key = this.radioKey(input);
        const list = radioGroups.get(key);
        if (list) list.push(input);
        else radioGroups.set(key, [input]);
        continue;
      }
      const field = this.describe(el);
      next.set(field.id, { field, elements: [el] });
    }
    for (const radios of radioGroups.values()) {
      const first = radios[0] as HTMLInputElement;
      const id = this.idFor(first);
      next.set(id, { field: this.describeRadioGroup(id, radios), elements: radios });
    }

    this.entries = next;
    this.startObserving();
    const fields = this.orderByDocument([...next.values()]).map((e) => e.field);
    joinParts(fields);
    return fields;
  }

  // ---- description -------------------------------------------------------

  private idFor(el: Element): string {
    let id = this.ids.get(el);
    if (!id) {
      id = `${this.idPrefix}${++this.counter}`;
      this.ids.set(el, id);
    }
    return id;
  }

  private radioKey(input: HTMLInputElement): string {
    return `${this.groupId(input.form ?? input.getRootNode())}|${input.name || this.idFor(input)}`;
  }

  private groupId(owner: object): number {
    let id = this.groupIds.get(owner);
    if (id === undefined) {
      id = ++this.groupCounter;
      this.groupIds.set(owner, id);
    }
    return id;
  }

  private kindOf(el: Control): ControlKind {
    if (el.tagName === 'TEXTAREA') return 'textarea';
    if (el.tagName === 'SELECT') return 'select';
    if (el.tagName === 'INPUT') {
      const t = (el as HTMLInputElement).type;
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      return 'text';
    }
    return 'contenteditable';
  }

  private inputTypeOf(el: Control): string {
    switch (el.tagName) {
      case 'TEXTAREA':
        return 'textarea';
      case 'SELECT':
        return 'select';
      case 'INPUT':
        return (el as HTMLInputElement).type || 'text';
      default:
        return 'contenteditable';
    }
  }

  private fingerprint(
    inputType: string,
    name: string | undefined,
    id: string | undefined,
    label: string,
    placeholder?: string,
  ): string {
    const key = name
      ? `n:${name}`
      : label
        ? `l:${normalize(label)}`
        : placeholder
          ? `p:${normalize(placeholder)}`
          : `i:${id ?? ''}`;
    return `${inputType}|${key}`;
  }

  private bestLabel(
    el: Element,
    signals: { label?: string; ariaLabel?: string; placeholder?: string; name?: string; id?: string },
  ): string {
    const placeholder = signals.placeholder && !looksLikeExample(signals.placeholder) ? signals.placeholder : '';
    const nearby = nearbyText(el);
    return (
      signals.label ||
      signals.ariaLabel ||
      placeholder ||
      // Text beside the control (e.g. a label in the neighbouring column) beats an attribute name.
      (nearby.length <= 40 ? nearby : '') ||
      signals.placeholder ||
      prettify(signals.name) ||
      prettify(signals.id) ||
      nearby ||
      'Unlabeled field'
    );
  }

  private describe(el: Control): ScannedField {
    const inputType = this.inputTypeOf(el);
    const kind = this.kindOf(el);
    if (inputType === 'password') this.secret.add(el);
    const signals = readSignals(el, inputType);
    let detection = detectFieldType(signals);
    const isChoice = kind === 'checkbox';
    const constraints = readConstraints(el);
    // A text field that tells you how to write a date (DD/MM/YYYY...) wants one.
    const dateFormat =
      kind === 'text' && (inputType === 'text' || inputType === 'search')
        ? detectDateFormat(
            [
              signals.placeholder,
              signals.label,
              signals.ariaLabel,
              el.getAttribute('title') ?? undefined,
              describedBy(el),
              nearbyText(el),
            ],
            constraints.pattern,
          )
        : null;
    if (dateFormat && detection.type === 'unknown') {
      detection = { type: 'currentDate', confidence: 0.5, needsReview: true, alternatives: detection.alternatives };
    }
    // A full date (DD/MM/YYYY) is not a card's MM/YY: something else that expires.
    const ownFormat =
      dateFormat !== null && detectDateFormat([signals.placeholder, signals.label, signals.ariaLabel]) !== null;
    const fullDate = ownFormat || inputType === 'date' || inputType === 'datetime-local';
    if (fullDate && detection.type === 'cardExpiry') detection = { ...detection, type: 'futureDate' };
    // A field that spells out a full date wants a date, whatever else its label mentions ("Invoice date").
    if (ownFormat && !DATE_TYPES.has(detection.type)) {
      const other = detection.alternatives.find((a) => DATE_TYPES.has(a.type));
      const type = other?.type ?? 'currentDate';
      detection = { type, confidence: 0.5, needsReview: true, alternatives: detection.alternatives };
    }
    // Likewise a text field that says HH:MM wants a time.
    const timeFormat =
      kind === 'text' && !dateFormat && (inputType === 'text' || inputType === 'search')
        ? detectTimeFormat([
            signals.placeholder,
            signals.label,
            signals.ariaLabel,
            el.getAttribute('title') ?? undefined,
            describedBy(el),
          ])
        : null;
    if (timeFormat && detection.type === 'unknown') {
      detection = { type: 'randomTime', confidence: 0.5, needsReview: true, alternatives: detection.alternatives };
    }
    const field: ScannedField = {
      id: this.idFor(el),
      kind,
      inputType,
      label: this.bestLabel(el, signals),
      detection: isChoice ? { type: 'unknown', confidence: 1, needsReview: false, alternatives: [] } : detection,
      constraints,
      risk: assessRisk(signals, detection.type),
      fingerprint: this.fingerprint(inputType, signals.name, signals.id, signals.label ?? '', signals.placeholder),
      hasValue: this.hasValue(el, kind),
    };
    if (dateFormat) field.dateFormat = dateFormat;
    const words = normalize([signals.label, signals.ariaLabel, signals.placeholder, signals.name].join(' '));
    if (field.detection.type === 'cardExpiry' && /\bmm ?yyyy\b/.test(words)) field.longYear = true;
    if (field.detection.type === 'marks' && /\b([cs]?gpa)\b/.test(words))
      field.gradeMax = /\bgpa\b/.test(words) ? 4 : 10;
    const skip = neverGuess(el, inputType, signals);
    if (skip) field.skipGuess = skip;
    if (timeFormat) field.timeFormat = timeFormat;
    if (signals.name) field.name = signals.name;
    if (kind === 'select') field.options = readSelectOptions(el as HTMLSelectElement);
    if (!dateFormat) assignPart(field, signals);
    // A number box can't hold a whole date, only a piece of one.
    if (inputType === 'number' && !field.part && !NUMERIC_TYPES.has(field.detection.type)) {
      field.detection = {
        type: 'unknown',
        confidence: 0,
        needsReview: true,
        alternatives: field.detection.alternatives,
      };
    }
    return field;
  }

  private describeRadioGroup(id: string, radios: HTMLInputElement[]): ScannedField {
    const first = radios[0] as HTMLInputElement;
    const legend = first.closest('fieldset')?.querySelector('legend')?.textContent;
    const groupAria = first.closest('[role="radiogroup"]')?.getAttribute('aria-label');
    const options: FieldOption[] = radios.map((r) => ({
      value: r.value,
      label: labelText(r) || r.getAttribute('aria-label') || r.value,
    }));
    const label =
      (legend ?? '').replace(/\s+/g, ' ').trim() || groupAria || nearbyText(first) || prettify(first.name) || 'Choice';
    const signals = readSignals(first, 'radio');
    return {
      id,
      kind: 'radio',
      inputType: 'radio',
      label,
      ...(first.name ? { name: first.name } : {}),
      detection: { type: 'unknown', confidence: 1, needsReview: false, alternatives: [] },
      constraints: { required: radios.some((r) => r.required) },
      options,
      risk: null,
      fingerprint: this.fingerprint('radio', first.name, first.id, label, signals.placeholder),
      hasValue: radios.some((r) => r.checked),
    };
  }

  private hasValue(el: Control, kind: ControlKind): boolean {
    if (kind === 'checkbox') return (el as HTMLInputElement).checked;
    if (kind === 'contenteditable') return (el.textContent ?? '').trim() !== '';
    if (kind === 'select') {
      const s = el as HTMLSelectElement;
      return s.selectedIndex > 0 || (s.selectedIndex === 0 && s.value !== '');
    }
    return (el as HTMLInputElement).value !== '';
  }

  private orderByDocument(entries: Entry[]): Entry[] {
    return entries.sort((a, b) => {
      const ea = a.elements[0] as Element;
      const eb = b.elements[0] as Element;
      if (ea === eb) return 0;
      const pos = ea.compareDocumentPosition(eb);
      if (pos & Node.DOCUMENT_POSITION_DISCONNECTED) return 0;
      return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  // ---- watching ------------------------------------------------------------

  private startObserving(): void {
    if (this.listeners.size === 0) return;
    if (!this.observer) {
      this.observer = new MutationObserver((records) => {
        if (records.every((r) => this.isOwnMutation(r))) return;
        this.schedule();
      });
    }
    // Observe the document and every open shadow root found so far.
    for (const root of collectRoots(this.doc)) {
      if (this.observed.has(root)) continue;
      this.observed.add(root);
      this.observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['type', 'disabled', 'readonly', 'hidden', 'style', 'class', 'contenteditable', 'name'],
      });
    }
  }

  private isOwnMutation(r: MutationRecord): boolean {
    for (const host of this.ignoredHosts) {
      if (r.target === host || host.contains(r.target)) return true;
      if ([...r.addedNodes, ...r.removedNodes].some((n) => n === host)) return true;
    }
    return false;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      for (const cb of this.listeners) cb();
    }, this.debounceMs);
  }
}

/** Placeholders like "name@example.com" or "e.g. 12345" are sample data, not a description of the field. */
function looksLikeExample(s: string): boolean {
  return /@|^\+?\d|^e\.g\.|^eg\s|example|^https?:\/\//i.test(s.trim());
}

/** "billing[first_name]" -> "billing first name" for a last-resort label. */
function prettify(s: string | undefined): string {
  if (!s) return '';
  const n = normalize(s);
  // Auto-generated ids ("input-26", ":r1:") are not useful labels.
  if (/^[a-z]*\s?\d+$/.test(n) || n.length < 2) return '';
  return n.charAt(0).toUpperCase() + n.slice(1);
}
