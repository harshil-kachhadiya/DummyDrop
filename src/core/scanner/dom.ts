import { normalize, type Signals } from '../detection';
import type { Constraints } from '../types';
import type { FieldOption } from './types';

/** Input types we never offer for filling. */
const SKIP_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'color', 'range', 'search']);

export type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;

const SELECTOR = 'input, textarea, select, [contenteditable]';

const clean = (s: string | null | undefined, max = 120): string =>
  (s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[\s*:]+$/, '')
    .trim()
    .slice(0, max);

/** Every root (document + open shadow roots) reachable from `root`, depth-first. */
export function collectRoots(
  root: Document | ShadowRoot,
  out: (Document | ShadowRoot)[] = [],
): (Document | ShadowRoot)[] {
  out.push(root);
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) collectRoots(el.shadowRoot, out);
  }
  return out;
}

/** All candidate controls in the root's tree, piercing open shadow DOM. */
export function collectControls(root: Document | ShadowRoot): Control[] {
  const out: Control[] = [];
  for (const r of collectRoots(root)) {
    for (const el of r.querySelectorAll<HTMLElement>(SELECTOR)) out.push(el);
  }
  return out;
}

export function isContentEditableHost(el: Element): boolean {
  const v = el.getAttribute('contenteditable');
  if (v === null || v === 'false') return false;
  // Only the outermost editable region is a field.
  const parent = el.parentElement;
  return !(parent && parent.closest('[contenteditable]:not([contenteditable="false"])'));
}

/** Whether a candidate is a real, user-facing, fillable control. */
export function isFillable(el: Control, checkLayout: boolean): boolean {
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const t = (el as HTMLInputElement).type;
    if (SKIP_INPUT_TYPES.has(t)) return false;
  } else if (tag !== 'TEXTAREA' && tag !== 'SELECT') {
    if (!isContentEditableHost(el)) return false;
  }
  // `:disabled` also covers controls inside a disabled <fieldset>, whose own `disabled` stays false.
  if (el.matches(':disabled') || (el as HTMLInputElement).readOnly) return false;
  if (el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-hidden') === 'true') return false;
  return isVisible(el, checkLayout);
}

export function isVisible(el: Element, checkLayout: boolean): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  // Walk up through shadow boundaries checking hidden/display/visibility.
  let node: Element | null = el;
  // How far everything around the control is scrolled: what is scrolled out of view is still on the page.
  let scrolledX = 0;
  let scrolledY = 0;
  while (node) {
    if (node.hasAttribute('hidden')) return false;
    if (checkLayout && node !== el) {
      scrolledX += node.scrollLeft;
      scrolledY += node.scrollTop;
    }
    const cs = view.getComputedStyle(node);
    if (cs.display === 'none') return false;
    if (node === el && (cs.visibility === 'hidden' || cs.visibility === 'collapse')) return false;
    if (node === el && Number(cs.opacity) === 0 && el.tagName !== 'INPUT') return false;
    const parent: Element | null = node.parentElement;
    if (parent) node = parent;
    else {
      const rootNode = node.getRootNode();
      node = rootNode instanceof view.ShadowRoot ? rootNode.host : null;
    }
  }
  if (!checkLayout) return true;
  const rect = el.getBoundingClientRect();
  // Honeypots are commonly 0x0 or parked far off-screen.
  if (rect.width < 1 && rect.height < 1) {
    const type = (el as HTMLInputElement).type;
    // Custom-styled checkboxes/radios are often visually hidden; keep them if labelled.
    return (type === 'checkbox' || type === 'radio') && labelElements(el).length > 0;
  }
  if (rect.right + scrolledX < 0 || rect.bottom + scrolledY < 0) return false;
  return true;
}

function textWithoutControls(node: Element): string {
  const clone = node.cloneNode(true) as Element;
  clone.querySelectorAll('input, select, textarea, button, script, style').forEach((n) => n.remove());
  return clone.textContent ?? '';
}

function labelElements(el: Element): HTMLLabelElement[] {
  const labels = (el as HTMLInputElement).labels;
  return labels ? Array.from(labels) : [];
}

/** Text of the <label>(s) or aria-labelledby targets for a control. */
export function labelText(el: Element): string {
  const parts: string[] = [];
  for (const l of labelElements(el)) parts.push(textWithoutControls(l));
  if (parts.length === 0) {
    const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    const root = el.getRootNode() as Document | ShadowRoot;
    for (const id of ids) {
      const target = root.getElementById?.(id) ?? el.ownerDocument.getElementById(id);
      if (target) parts.push(textWithoutControls(target));
    }
  }
  return clean(parts.join(' '));
}

function ownText(node: Element | null): string {
  if (!node) return '';
  if (node.querySelector('input, select, textarea')) return '';
  return clean(node.textContent, 80);
}

/** Visible text close to a control that may describe it (previous cell, sibling, legend). */
export function nearbyText(el: Element): string {
  const found: string[] = [];
  const push = (s: string): void => {
    if (s) found.push(s);
  };
  const cell = el.closest('td, th');
  if (cell) push(ownText(cell.previousElementSibling));
  push(ownText(el.previousElementSibling));
  push(ownText(el.parentElement?.previousElementSibling ?? null));
  const legend = el.closest('fieldset')?.querySelector('legend');
  if (legend) push(clean(legend.textContent, 80));
  return found.slice(0, 2).join(' ');
}

export function readConstraints(el: Control): Constraints {
  const c: Constraints = {};
  const input = el as HTMLInputElement;
  const attr = (n: string): string | null => el.getAttribute(n);
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    if (input.maxLength >= 0) c.maxLength = input.maxLength;
    if (input.minLength >= 0) c.minLength = input.minLength;
  }
  if (el.tagName === 'INPUT') {
    const min = attr('min');
    const max = attr('max');
    const step = attr('step');
    const pattern = attr('pattern');
    if (min !== null && min !== '') c.min = min;
    if (max !== null && max !== '') c.max = max;
    if (step !== null && step !== '') c.step = step;
    if (pattern) c.pattern = pattern;
  }
  if (input.required || attr('aria-required') === 'true') c.required = true;
  return c;
}

const PLACEHOLDER_OPTION = /^(select|choose|pick|please|none|n\/a)\b/i;
/** A first option such as "Month" that only names the list below it. */
const LIST_NAME_OPTION = /^(day|month|year|dd|mm|yy|yyyy|hour|minute|date)s?$/i;

function isPlaceholderOption(o: HTMLOptionElement, i: number, label: string, next: string | undefined): boolean {
  if (o.disabled || o.value === '') return true;
  // "- Select -", "[Select]", "== Choose ==" and rows of dashes.
  const words = label.replace(/^[^\p{L}\p{N}+]+/u, '');
  if (/^[\s\-–—_=.*•]+$/.test(label)) return true;
  if (i !== 0) return false;
  return PLACEHOLDER_OPTION.test(words) || (LIST_NAME_OPTION.test(words) && /^(\d|jan)/i.test(next ?? ''));
}

export function readSelectOptions(select: HTMLSelectElement): FieldOption[] {
  const all = Array.from(select.options);
  return all.map((o, i) => {
    const label = clean(o.textContent, 80);
    const placeholder = isPlaceholderOption(o, i, label, all[i + 1]?.textContent?.trim());
    return { value: o.value, label, ...(placeholder ? { placeholder: true } : {}) };
  });
}

/** Build the detection signals for one control (radio groups pass their first radio). */
export function readSignals(el: Control, kindType: string): Signals {
  const get = (n: string): string | undefined => el.getAttribute(n) ?? undefined;
  const sig: Signals = {
    inputType: kindType,
    nearby: nearbyText(el),
  };
  const set = <K extends keyof Signals>(k: K, v: Signals[K] | undefined | ''): void => {
    if (v !== undefined && v !== '') sig[k] = v as Signals[K];
  };
  set('name', get('name'));
  set('id', get('id'));
  set('placeholder', get('placeholder') ?? get('data-placeholder'));
  set('ariaLabel', get('aria-label') ?? get('title'));
  set('label', labelText(el));
  set('autocomplete', get('autocomplete'));
  set('pattern', get('pattern'));
  const maxLength = (el as HTMLInputElement).maxLength;
  if (typeof maxLength === 'number' && maxLength >= 0) sig.maxLength = maxLength;
  if (el.tagName === 'SELECT') {
    const labels = Array.from((el as HTMLSelectElement).options)
      .slice(0, 80)
      .map((o) => o.textContent ?? '')
      .join(' ');
    set('optionsText', normalize(labels));
  }
  return sig;
}

/**
 * Visible iframes from another origin. Without host access to that origin the
 * extension cannot run inside them, so their fields stay hidden from the scan;
 * the popup uses this list to offer a per-site "Allow access" button.
 */
export function blockedFrameOrigins(doc: Document, checkLayout: boolean): string[] {
  const out = new Set<string>();
  const here = doc.location?.origin;
  for (const root of collectRoots(doc)) {
    for (const frame of root.querySelectorAll('iframe')) {
      if (frame.contentDocument) continue; // same origin: reachable
      const src = frame.getAttribute('src');
      if (!src) continue;
      let origin: string;
      try {
        const u = new URL(src, doc.baseURI);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
        origin = u.origin;
      } catch {
        continue;
      }
      if (origin === here) continue;
      if (!isVisible(frame, checkLayout)) continue;
      // Tracking pixels and 1x1 widgets are not forms.
      if (checkLayout) {
        const r = frame.getBoundingClientRect();
        if (r.width < 24 || r.height < 24) continue;
      }
      out.add(origin);
    }
  }
  return [...out];
}
