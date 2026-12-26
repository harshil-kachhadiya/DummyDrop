/**
 * Low-level DOM writes that behave like a person typing, so React, Angular,
 * Vue and plain listeners all register the change. Every write returns an
 * undo snapshot of the exact previous state.
 */

type TextLike = HTMLInputElement | HTMLTextAreaElement;
type ValueControl = TextLike | HTMLSelectElement;

export type Snapshot =
  | { kind: 'value'; el: TextLike; prev: string }
  | { kind: 'select'; el: HTMLSelectElement; prev: boolean[] }
  | { kind: 'checked'; el: HTMLInputElement; prev: boolean }
  | { kind: 'radio'; els: HTMLInputElement[]; prev: HTMLInputElement | null }
  | { kind: 'editable'; el: HTMLElement; prev: string };

type Win = Window & typeof globalThis;
const winOf = (el: Element): Win => el.ownerDocument.defaultView as Win;

// ---------- events ----------

function fire(el: Element, make: (win: Win) => Event): void {
  el.dispatchEvent(make(winOf(el)));
}

function focusEl(el: HTMLElement): void {
  let fired = false;
  const mark = (): void => {
    fired = true;
  };
  el.addEventListener('focus', mark, { once: true });
  try {
    el.focus({ preventScroll: true });
  } catch {
    /* not focusable */
  }
  el.removeEventListener('focus', mark);
  if (fired) return;
  // The page window isn't focused (the popup has focus): emit what a focus would.
  fire(el, (w) => new w.FocusEvent('focus', { bubbles: false }));
  fire(el, (w) => new w.FocusEvent('focusin', { bubbles: true }));
}

function blurEl(el: HTMLElement): void {
  let fired = false;
  const mark = (): void => {
    fired = true;
  };
  el.addEventListener('blur', mark, { once: true });
  try {
    el.blur();
  } catch {
    /* ignore */
  }
  el.removeEventListener('blur', mark);
  if (fired) return;
  fire(el, (w) => new w.FocusEvent('blur', { bubbles: false }));
  fire(el, (w) => new w.FocusEvent('focusout', { bubbles: true }));
}

function inputEvent(el: Element, data: string | null, inputType: string): void {
  fire(el, (w) => new w.InputEvent('input', { bubbles: true, composed: true, inputType, data }));
}

function changeEvent(el: Element): void {
  fire(el, (w) => new w.Event('change', { bubbles: true }));
}

// ---------- native setters ----------

/** Set `.value` through the prototype so framework value-trackers see a real change. */
export function setNativeValue(el: ValueControl, value: string): void {
  const win = winOf(el);
  const proto =
    el instanceof win.HTMLTextAreaElement
      ? win.HTMLTextAreaElement.prototype
      : el instanceof win.HTMLSelectElement
        ? win.HTMLSelectElement.prototype
        : win.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

function setNativeChecked(el: HTMLInputElement, checked: boolean): void {
  const win = winOf(el);
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'checked')?.set;
  if (setter) setter.call(el, checked);
  else el.checked = checked;
}

// ---------- writers ----------

/** Type a value into an input/textarea. Returns the snapshot to undo it. */
export function writeText(el: TextLike, value: string, inputType = 'insertText'): Snapshot {
  const snap: Snapshot = { kind: 'value', el, prev: el.value };
  focusEl(el);
  setNativeValue(el, value);
  inputEvent(el, value, inputType);
  changeEvent(el);
  blurEl(el);
  return snap;
}

export function writeSelect(el: HTMLSelectElement, optionIndex: number): Snapshot {
  const snap: Snapshot = { kind: 'select', el, prev: Array.from(el.options).map((o) => o.selected) };
  focusEl(el);
  const option = el.options[optionIndex];
  if (option) {
    if (el.multiple) {
      for (const o of Array.from(el.options)) o.selected = false;
      option.selected = true;
    } else {
      setNativeValue(el, option.value);
      if (el.selectedIndex !== optionIndex) el.selectedIndex = optionIndex;
    }
  }
  inputEvent(el, null, 'insertReplacementText');
  changeEvent(el);
  blurEl(el);
  return snap;
}

export function writeChecked(el: HTMLInputElement, desired: boolean): Snapshot {
  const snap: Snapshot = { kind: 'checked', el, prev: el.checked };
  if (el.checked !== desired) {
    el.click(); // real activation: toggles and fires click/input/change
    if (el.checked !== desired) {
      // A handler cancelled the click: force the state and notify listeners.
      setNativeChecked(el, desired);
      inputEvent(el, null, 'insertReplacementText');
      changeEvent(el);
    }
  }
  return snap;
}

export function writeRadio(group: HTMLInputElement[], choice: HTMLInputElement): Snapshot {
  const snap: Snapshot = { kind: 'radio', els: group, prev: group.find((r) => r.checked) ?? null };
  if (!choice.checked) {
    choice.click();
    if (!choice.checked) {
      setNativeChecked(choice, true);
      inputEvent(choice, null, 'insertReplacementText');
      changeEvent(choice);
    }
  }
  return snap;
}

/** Uncheck every radio of a group (a radio can't be unchecked by clicking). */
export function clearRadio(group: HTMLInputElement[]): Snapshot {
  const current = group.find((r) => r.checked) ?? null;
  const snap: Snapshot = { kind: 'radio', els: group, prev: current };
  if (current) {
    for (const r of group) setNativeChecked(r, false);
    inputEvent(current, null, 'insertReplacementText');
    changeEvent(current);
  }
  return snap;
}

export function writeEditable(el: HTMLElement, value: string): Snapshot {
  const snap: Snapshot = { kind: 'editable', el, prev: el.innerHTML };
  focusEl(el);
  // Rich-text editors (Slate, Lexical, ProseMirror...) update their model from a cancelable
  // `beforeinput` and then apply the edit themselves. If one cancels it, leave the DOM to it;
  // otherwise insert the text and report it with `input`, like a plain editable element.
  const handled = !el.dispatchEvent(
    new (winOf(el).InputEvent)('beforeinput', {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: 'insertText',
      data: value,
    }),
  );
  if (!handled) {
    el.textContent = value;
    inputEvent(el, value, 'insertText');
  }
  changeEvent(el);
  blurEl(el);
  return snap;
}

// ---------- undo ----------

/** Restore a snapshot; returns false when the element is gone from the page. */
export function restore(snap: Snapshot): boolean {
  switch (snap.kind) {
    case 'value': {
      if (!snap.el.isConnected) return false;
      focusEl(snap.el);
      setNativeValue(snap.el, snap.prev);
      inputEvent(snap.el, null, 'historyUndo');
      changeEvent(snap.el);
      blurEl(snap.el);
      return true;
    }
    case 'select': {
      if (!snap.el.isConnected) return false;
      const { el } = snap;
      focusEl(el);
      Array.from(el.options).forEach((o, i) => {
        o.selected = snap.prev[i] ?? false;
      });
      // Nothing was selected before: without this the browser keeps an option selected.
      if (!el.multiple && !snap.prev.includes(true)) el.selectedIndex = -1;
      inputEvent(el, null, 'historyUndo');
      changeEvent(el);
      blurEl(el);
      return true;
    }
    case 'checked': {
      if (!snap.el.isConnected) return false;
      if (snap.el.checked !== snap.prev) {
        snap.el.click();
        if (snap.el.checked !== snap.prev) {
          setNativeChecked(snap.el, snap.prev);
          inputEvent(snap.el, null, 'historyUndo');
          changeEvent(snap.el);
        }
      }
      return true;
    }
    case 'radio': {
      const live = snap.els.filter((r) => r.isConnected);
      if (live.length === 0) return false;
      if (snap.prev && snap.prev.isConnected) {
        if (!snap.prev.checked) snap.prev.click();
      } else {
        // A radio group cannot be unchecked by clicking: clear it directly.
        const current = live.find((r) => r.checked);
        for (const r of live) setNativeChecked(r, false);
        if (current) {
          inputEvent(current, null, 'historyUndo');
          changeEvent(current);
        }
      }
      return true;
    }
    case 'editable': {
      if (!snap.el.isConnected) return false;
      focusEl(snap.el);
      snap.el.innerHTML = snap.prev;
      inputEvent(snap.el, null, 'historyUndo');
      changeEvent(snap.el);
      blurEl(snap.el);
      return true;
    }
  }
}
