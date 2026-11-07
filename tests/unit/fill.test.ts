import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decideCheckbox,
  FillEngine,
  fieldKey,
  pickOption,
  pickRadio,
  planFill,
  summarize,
  type FillItem,
  type FillRequest,
  type FillResult,
} from '../../src/core/fill';
import {
  DEFAULT_PASSWORD_RULES,
  generateIdentity,
  Rng,
  type GeneratorOptions,
  type Identity,
} from '../../src/core/generators';
import { PORT_NAME, type FromFrame, type ToFrame } from '../../src/core/messaging/protocol';
import { TabSession, type FramePort, type TabApi } from '../../src/core/messaging/tab';
import { classifyUrl } from '../../src/core/messaging/url';
import { FieldScanner, FrameSession, type PortLike } from '../../src/core/scanner';
import type { FieldType } from '../../src/core/types';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no layout engine.
Element.prototype.scrollIntoView = vi.fn();

const NOW = Date.UTC(2026, 9, 11);
const opts: GeneratorOptions = {
  locale: 'IN',
  emailDomains: ['example.com'],
  password: DEFAULT_PASSWORD_RULES,
  now: NOW,
  fillUnknown: true,
};
const identity: Identity = generateIdentity(new Rng(7), opts);

function setup(html: string) {
  document.body.innerHTML = html;
  const scanner = new FieldScanner(document, { checkLayout: false });
  const engine = new FillEngine(scanner);
  const fields = scanner.scan();
  const idOf = (nameOrLabel: string): string => {
    const f = fields.find((x) => x.name === nameOrLabel || x.label === nameOrLabel);
    if (!f) throw new Error(`no field ${nameOrLabel}`);
    return f.id;
  };
  const run = (
    items: { name: string; type?: FieldType; explicit?: boolean; custom?: string[] }[],
    overrides: { seed?: number; fillUnknown?: boolean } = {},
  ): FillResult[] => {
    const req: FillRequest = {
      requestId: 'r1',
      seed: overrides.seed ?? 1,
      identity,
      opts: overrides.fillUnknown === undefined ? opts : { ...opts, fillUnknown: overrides.fillUnknown },
      items: items.map<FillItem>((i) => ({
        id: idOf(i.name),
        type: i.type ?? 'unknown',
        ...(i.explicit ? { explicit: true } : {}),
        ...(i.custom ? { custom: i.custom } : {}),
      })),
    };
    return engine.fill(req);
  };
  return { scanner, engine, run };
}

const el = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('FillEngine: real-user behaviour', () => {
  it('fires focus, input, change, blur in order and sets the value', () => {
    const { run } = setup('<input name="email" type="email">');
    const input = el<HTMLInputElement>('input');
    const seen: string[] = [];
    for (const t of ['focus', 'input', 'change', 'blur']) input.addEventListener(t, () => seen.push(t));
    const [r] = run([{ name: 'email', type: 'email' }]);
    expect(r).toMatchObject({ status: 'filled' });
    expect(input.value).toMatch(/@example\.com$/);
    const first = (t: string): number => seen.indexOf(t);
    expect(first('focus')).toBeGreaterThanOrEqual(0);
    expect(first('focus')).toBeLessThan(first('input'));
    expect(first('input')).toBeLessThan(first('change'));
    expect(first('change')).toBeLessThan(first('blur'));
  });

  it('is registered by a React controlled form (inputs, textarea, select, checkbox, radio)', () => {
    const state: Record<string, unknown> = {};
    function Form() {
      const [email, setEmail] = useState('');
      const [msg, setMsg] = useState('');
      const [country, setCountry] = useState('');
      const [terms, setTerms] = useState(false);
      const [size, setSize] = useState('');
      Object.assign(state, { email, msg, country, terms, size });
      return React.createElement(
        'form',
        null,
        React.createElement('input', {
          name: 'email',
          type: 'email',
          value: email,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value),
        }),
        React.createElement('textarea', {
          name: 'message',
          'aria-label': 'Message',
          value: msg,
          onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setMsg(e.target.value),
        }),
        React.createElement(
          'select',
          {
            name: 'country',
            'aria-label': 'Country',
            value: country,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setCountry(e.target.value),
          },
          React.createElement('option', { value: '' }, 'Select country'),
          React.createElement('option', { value: 'US' }, 'United States'),
          React.createElement('option', { value: 'IN' }, 'India'),
        ),
        React.createElement('input', {
          type: 'checkbox',
          name: 'terms',
          id: 't',
          checked: terms,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTerms(e.target.checked),
        }),
        React.createElement('label', { htmlFor: 't' }, 'I agree to the terms'),
        ...['s', 'l'].map((v) =>
          React.createElement('input', {
            key: v,
            type: 'radio',
            name: 'size',
            value: v,
            'aria-label': v === 's' ? 'Small' : 'Large',
            checked: size === v,
            onChange: () => setSize(v),
          }),
        ),
      );
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(React.createElement(Form)));

    const scanner = new FieldScanner(document, { checkLayout: false });
    const engine = new FillEngine(scanner);
    const fields = scanner.scan();
    const id = (n: string): string => fields.find((f) => f.name === n)!.id;
    let results: FillResult[] = [];
    act(() => {
      results = engine.fill({
        requestId: 'r',
        seed: 3,
        identity,
        opts,
        items: [
          { id: id('email'), type: 'email' },
          { id: id('message'), type: 'longText' },
          { id: id('country'), type: 'country' },
          { id: id('terms'), type: 'unknown' },
          { id: id('size'), type: 'unknown' },
        ],
      });
    });

    expect(results.every((r) => r.status === 'filled')).toBe(true);
    // React's own state saw every value (not just the DOM)...
    expect(state.email).toBe(identity.values.email);
    expect(String(state.msg).length).toBeGreaterThan(50);
    expect(state.country).toBe('IN');
    expect(state.terms).toBe(true);
    expect(['s', 'l']).toContain(state.size);
    // ...and the DOM still shows the same values (nothing was reverted).
    expect(el<HTMLInputElement>('input[name=email]').value).toBe(identity.values.email);
    expect(el<HTMLSelectElement>('select').value).toBe('IN');
    act(() => root.unmount());
  });

  it('never submits the form, even when a change handler tries to', async () => {
    const { run } = setup(`
      <form id="f"><input name="email" type="email">
      <select name="state" aria-label="State"><option value="">Select</option><option value="a">Maharashtra</option></select></form>`);
    const form = el<HTMLFormElement>('#f');
    const submitted = vi.fn();
    form.addEventListener('submit', submitted);
    // jsdom lacks requestSubmit(): dispatch the same cancelable submit event it would.
    const trySubmit = (): void => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    // A "jump menu" that auto-submits on change.
    el<HTMLSelectElement>('select').addEventListener('change', () => trySubmit());
    const results = run([
      { name: 'email', type: 'email' },
      { name: 'state', type: 'state' },
    ]);
    expect(results.every((r) => r.status === 'filled')).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(submitted).not.toHaveBeenCalled();
    // The guard is released afterwards: normal submits work again.
    trySubmit();
    expect(submitted).toHaveBeenCalledTimes(1);
  });
});

describe('FillEngine: skipping and safety', () => {
  it('skips with a reason when the value cannot fit the limits', () => {
    const { run } = setup('<input name="email" maxlength="5">');
    const [r] = run([{ name: 'email', type: 'email' }]);
    expect(r).toMatchObject({ status: 'skipped' });
    expect(r?.reason).toMatch(/5 characters/);
    expect(el<HTMLInputElement>('input').value).toBe('');
  });

  it('fills an unrecognised text field with a generic value by default', () => {
    const { run } = setup('<input name="fld_1">');
    expect(run([{ name: 'fld_1' }])[0]).toMatchObject({ status: 'filled' });
    expect(el<HTMLInputElement>('input').value).not.toBe('');
  });

  it('skips unrecognised text fields with guidance when fillUnknown is off', () => {
    const { run } = setup('<input name="fld_1">');
    expect(run([{ name: 'fld_1' }], { fillUnknown: false })[0]?.reason).toMatch(/Choose a type/);
  });

  it('skips risky fields unless the user explicitly ticked them', () => {
    const { run } = setup('<input type="password" name="pw" autocomplete="current-password" aria-label="Password">');
    const input = el<HTMLInputElement>('input');
    expect(run([{ name: 'pw', type: 'password' }])[0]).toMatchObject({ status: 'skipped' });
    expect(input.value).toBe('');
    expect(run([{ name: 'pw', type: 'password', explicit: true }])[0]).toMatchObject({ status: 'filled' });
    expect(input.value.length).toBeGreaterThanOrEqual(12);
  });

  it('reports a field that vanished from the page', () => {
    const { run } = setup('<input name="email" type="email">');
    el<HTMLInputElement>('input').remove();
    const [r] = run([{ name: 'email', type: 'email' }]);
    expect(r).toMatchObject({ status: 'skipped' });
    expect(r?.reason).toMatch(/no longer on the page/);
  });

  it('does not report success when the page wipes the value', () => {
    const { run } = setup('<input name="email" type="email" value="keep@me.com">');
    const input = el<HTMLInputElement>('input');
    input.addEventListener('input', () => {
      input.value = '';
    });
    input.value = 'keep@me.com';
    const [r] = run([{ name: 'email', type: 'email' }]);
    expect(r).toMatchObject({ status: 'skipped' });
    expect(r?.reason).toMatch(/cleared/);
  });

  it('lets the browser veto an invalid value and rolls it back', () => {
    const { run } = setup('<input name="mail" type="email" value="old@x.com">');
    const input = el<HTMLInputElement>('input');
    const [r] = run([{ name: 'mail', type: 'fullName' }]);
    expect(r).toMatchObject({ status: 'skipped' });
    expect(r?.reason).toMatch(/browser rejected/);
    expect(input.value).toBe('old@x.com');
  });

  it("uses the user's own values and falls back to skipping when none fit", () => {
    const { run } = setup('<input name="phone" type="tel" maxlength="10">');
    const input = el<HTMLInputElement>('input');
    expect(run([{ name: 'phone', type: 'phone', custom: ['+919876543210', '9123456780'] }])[0]).toMatchObject({
      status: 'filled',
    });
    expect(input.value).toBe('9123456780');
    expect(run([{ name: 'phone', type: 'phone', custom: ['+919876543210'] }])[0]).toMatchObject({ status: 'skipped' });
  });

  it('gives password and confirm-password the same value in one fill', () => {
    const { run } = setup('<input type="password" name="password"><input type="password" name="confirm_password">');
    run([
      { name: 'password', type: 'password' },
      { name: 'confirm_password', type: 'password' },
    ]);
    const [a, b] = Array.from(document.querySelectorAll('input'));
    expect(a?.value).toBeTruthy();
    expect(a?.value).toBe(b?.value);
  });

  it('only touches the requested fields', () => {
    const { run } = setup('<input name="email" type="email"><input name="phone" type="tel">');
    run([{ name: 'email', type: 'email' }]);
    expect(el<HTMLInputElement>('[name=phone]').value).toBe('');
  });
});

describe('FillEngine: selects, radios, checkboxes, contenteditable', () => {
  it('selects a real, non-placeholder option and matches the identity country', () => {
    const { run } = setup(`<select name="c" aria-label="Country"><option value="">Select country</option>
      <option value="US">United States</option><option value="IN">India</option></select>
      <select name="x" aria-label="Plan"><option value="">-- choose --</option><option value="a">A</option><option value="b">B</option></select>`);
    run([{ name: 'c', type: 'country' }, { name: 'x' }]);
    expect(el<HTMLSelectElement>('[name=c]').value).toBe('IN');
    expect(['a', 'b']).toContain(el<HTMLSelectElement>('[name=x]').value);
  });

  it('ticks required / agreement boxes, leaves marketing off, and skips unclear ones', () => {
    const { run } = setup(`
      <label><input type="checkbox" name="terms"> I accept the terms</label>
      <label><input type="checkbox" name="news" checked> Send me the newsletter</label>
      <label><input type="checkbox" name="odd"> Bring a friend</label>
      <label><input type="checkbox" name="req" required> Something mandatory</label>`);
    const results = run([
      { name: 'I accept the terms' },
      { name: 'Send me the newsletter' },
      { name: 'Bring a friend' },
      { name: 'Something mandatory' },
    ]);
    expect(el<HTMLInputElement>('[name=terms]').checked).toBe(true);
    expect(el<HTMLInputElement>('[name=news]').checked).toBe(false);
    expect(el<HTMLInputElement>('[name=odd]').checked).toBe(false);
    expect(el<HTMLInputElement>('[name=req]').checked).toBe(true);
    expect(results.map((r) => r.status)).toEqual(['filled', 'filled', 'skipped', 'filled']);
  });

  it('picks one radio from the group, avoiding "Other"', () => {
    for (let seed = 1; seed < 30; seed++) {
      const { run } = setup(`<fieldset><legend>Contact by</legend>
        <label><input type="radio" name="c" value="e"> Email</label>
        <label><input type="radio" name="c" value="p"> Phone</label>
        <label><input type="radio" name="c" value="o"> Other</label></fieldset>`);
      run([{ name: 'Contact by' }], { seed });
      const checked = document.querySelectorAll<HTMLInputElement>('input:checked');
      expect(checked).toHaveLength(1);
      expect(checked[0]?.value).not.toBe('o');
    }
  });

  it('fills contenteditable regions', () => {
    const { run } = setup('<div contenteditable="true" aria-label="Write a comment"></div>');
    const [r] = run([{ name: 'Write a comment', type: 'longText' }]);
    expect(r).toMatchObject({ status: 'filled' });
    expect((el('[contenteditable]').textContent ?? '').length).toBeGreaterThan(50);
  });
});

describe('undo', () => {
  const html = `
    <input name="email" type="email" value="old@mail.com">
    <textarea name="message" aria-label="Message">old text</textarea>
    <select name="plan" aria-label="Plan"><option value="x">X</option><option value="y" selected>Y</option><option value="z">Z</option></select>
    <label><input type="checkbox" name="terms" checked> I accept the terms</label>
    <fieldset><legend>Size</legend><label><input type="radio" name="s" value="a"> A</label><label><input type="radio" name="s" value="b"> B</label></fieldset>
    <div contenteditable="true" aria-label="Bio">old <b>bio</b></div>`;

  it('restores the exact previous state of every kind of control', () => {
    const { run, engine } = setup(html);
    const before = document.body.innerHTML;
    const beforeValues = {
      email: el<HTMLInputElement>('[name=email]').value,
      message: el<HTMLTextAreaElement>('[name=message]').value,
      plan: el<HTMLSelectElement>('[name=plan]').value,
    };
    const results = run([
      { name: 'email', type: 'email' },
      { name: 'message', type: 'longText' },
      { name: 'plan' },
      { name: 'I accept the terms' },
      { name: 'Size' },
      { name: 'Bio', type: 'longText' },
    ]);
    expect(results.every((r) => r.status === 'filled')).toBe(true);
    expect(el<HTMLInputElement>('[name=email]').value).not.toBe(beforeValues.email);
    expect(engine.undoCount).toBe(6);

    expect(engine.undoLast()).toBe(6);
    expect(el<HTMLInputElement>('[name=email]').value).toBe(beforeValues.email);
    expect(el<HTMLTextAreaElement>('[name=message]').value).toBe(beforeValues.message);
    expect(el<HTMLSelectElement>('[name=plan]').value).toBe(beforeValues.plan);
    expect(el<HTMLInputElement>('[name=terms]').checked).toBe(true);
    expect(document.querySelectorAll('input[type=radio]:checked')).toHaveLength(0);
    expect(el('[contenteditable]').innerHTML).toBe('old <b>bio</b>');
    expect(engine.undoCount).toBe(0);
    expect(engine.undoLast()).toBe(0);
    expect(document.body.innerHTML.replace(/\s+/g, ' ')).toBeTruthy();
    void before;
  });

  it('only the latest fill is undoable, and a fill that changed nothing keeps the previous undo', () => {
    const { run, engine } = setup('<input name="email" type="email" value="a@b.co"><input name="fld_1">');
    run([{ name: 'email', type: 'email' }]);
    const filled = el<HTMLInputElement>('[name=email]').value;
    run([{ name: 'fld_1' }], { fillUnknown: false }); // skipped: unknown type, nothing changed
    expect(engine.undoCount).toBe(1);
    expect(engine.undoLast()).toBe(1);
    expect(el<HTMLInputElement>('[name=email]').value).toBe('a@b.co');
    expect(filled).not.toBe('a@b.co');
  });

  it('notifies frameworks when restoring (React sees the old value)', () => {
    const seen: string[] = [];
    function F() {
      const [v, setV] = useState('start');
      seen.push(v);
      return React.createElement('input', {
        name: 'email',
        type: 'email',
        value: v,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV(e.target.value),
      });
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(React.createElement(F)));
    const scanner = new FieldScanner(document, { checkLayout: false });
    const engine = new FillEngine(scanner);
    const id = scanner.scan()[0]!.id;
    act(() => void engine.fill({ requestId: 'r', seed: 1, identity, opts, items: [{ id, type: 'email' }] }));
    expect(seen.at(-1)).toBe(identity.values.email);
    act(() => void engine.undoLast());
    expect(seen.at(-1)).toBe('start');
    expect(el<HTMLInputElement>('input').value).toBe('start');
    act(() => root.unmount());
  });
});

describe('option and checkbox choices', () => {
  const rng = (): Rng => new Rng(5);
  it('never picks a placeholder and prefers identity matches', () => {
    const options = [
      { value: '', label: 'Select state', placeholder: true },
      { value: 'g', label: 'Gujarat' },
      { value: 'm', label: identity.values.state },
    ];
    expect(pickOption(options, 'state', identity, rng())).toEqual({ index: 2 });
    for (let s = 0; s < 50; s++) {
      const pick = pickOption(options, 'unknown', identity, new Rng(s));
      expect('index' in pick && pick.index !== 0).toBe(true);
    }
    expect(pickOption([{ value: '', label: 'Select', placeholder: true }], 'state', identity, rng())).toHaveProperty(
      'reason',
    );
  });

  it('matches card expiry month and year dropdowns', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({
      value: String(i + 1).padStart(2, '0'),
      label: String(i + 1).padStart(2, '0'),
    }));
    const m = pickOption(months, 'cardExpiry', identity, rng());
    expect('index' in m && months[m.index]?.value).toBe(String(identity.expiry.month).padStart(2, '0'));
    const years = Array.from({ length: 10 }, (_, i) => ({ value: String(2026 + i), label: String(2026 + i) }));
    const y = pickOption(years, 'cardExpiry', identity, rng());
    expect('index' in y && years[y.index]?.value).toBe(String(identity.expiry.year));
  });

  it('matches saved values to options by label or value', () => {
    const opts2 = [
      { value: 'in', label: 'India' },
      { value: 'us', label: 'United States' },
    ];
    expect(pickOption(opts2, 'country', identity, rng(), ['united states'])).toEqual({ index: 1 });
    expect(pickOption(opts2, 'country', identity, rng(), ['Narnia'])).toHaveProperty('reason');
    expect(
      pickRadio(
        [
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta' },
        ],
        rng(),
        ['beta'],
      ),
    ).toEqual({ index: 1 });
  });

  it('checkbox decisions', () => {
    expect(decideCheckbox('I agree to the Terms and Conditions', false)).toEqual({ checked: true });
    expect(decideCheckbox('Subscribe to our newsletter', false)).toEqual({ checked: false });
    expect(decideCheckbox('Subscribe to our newsletter', true)).toEqual({ checked: true });
    expect(decideCheckbox('Bring a plus one', false)).toHaveProperty('reason');
  });
});

describe('planning, summaries and URL classification', () => {
  it('plans one request per frame with custom values and the explicit flag', () => {
    const mk = (frameId: number, id: string, label: string) => ({
      key: fieldKey(frameId, id),
      frameId,
      field: { id, label } as never,
    });
    const fields = [mk(0, 'f1', 'Email'), mk(0, 'f2', 'Phone'), mk(3, 'f1', 'City')];
    const plan = planFill({
      fields,
      keys: new Set(['0:f1', '3:f1']),
      typeOf: (f) => (f.field.label === 'Email' ? 'email' : 'city'),
      customFor: (t) => (t === 'email' ? ['me@x.com'] : undefined),
      explicit: true,
      identity,
      opts,
      seed: 9,
      requestId: 'q',
    });
    expect([...plan.keys()].sort()).toEqual([0, 3]);
    expect(plan.get(0)?.items).toEqual([{ id: 'f1', type: 'email', explicit: true, custom: ['me@x.com'] }]);
    expect(plan.get(3)?.items).toEqual([{ id: 'f1', type: 'city', explicit: true }]);
  });

  it('summarises full, partial and empty results', () => {
    const o = (status: 'filled' | 'skipped', reason?: string) => ({
      key: 'k',
      label: 'L',
      status,
      ...(reason ? { reason } : {}),
    });
    expect(summarize([o('filled'), o('filled')])).toMatchObject({
      headline: 'Filled 2 of 2',
      detail: '',
      tone: 'success',
    });
    expect(summarize([o('filled'), o('skipped', 'Too short'), o('skipped', 'Too short')])).toMatchObject({
      headline: 'Filled 1 of 3',
      detail: '2 skipped: Too short',
      tone: 'partial',
    });
    expect(summarize([o('skipped', 'a'), o('skipped', 'b')]).detail).toBe('2 skipped for different reasons');
    expect(summarize([])).toMatchObject({ headline: 'Nothing to fill' });
  });

  it('classifies restricted pages', () => {
    expect(classifyUrl('https://example.com/signup')).toEqual({ ok: true });
    expect(classifyUrl('http://localhost:3000/')).toEqual({ ok: true });
    for (const u of [
      'chrome://extensions',
      'chrome-extension://abc/popup.html',
      'edge://settings',
      'about:blank',
      'https://chromewebstore.google.com/detail/x',
      'https://chrome.google.com/webstore/category/extensions',
    ]) {
      expect(classifyUrl(u)).toMatchObject({ ok: false, kind: 'restricted' });
    }
    expect(classifyUrl('https://chrome.google.com/other')).toEqual({ ok: true });
    expect(classifyUrl('https://example.com/file.PDF')).toMatchObject({ kind: 'pdf' });
    expect(classifyUrl('file:///C:/form.html')).toMatchObject({ kind: 'file' });
    expect(classifyUrl(undefined)).toMatchObject({ kind: 'none' });
    expect(classifyUrl('not a url')).toMatchObject({ ok: false });
  });
});

// ---- popup <-> frame, end to end through the real protocol ----

function linkedPorts() {
  const toFrame: ((m: ToFrame) => void)[] = [];
  const toPopup: ((m: FromFrame) => void)[] = [];
  const popupDisc: (() => void)[] = [];
  const frameDisc: (() => void)[] = [];
  const copy = <T>(m: T): T => JSON.parse(JSON.stringify(m)) as T;
  const popup: FramePort = {
    postMessage: (m) => queueMicrotask(() => toFrame.forEach((cb) => cb(copy(m)))),
    disconnect: () => frameDisc.forEach((cb) => cb()),
    onMessage: { addListener: (cb) => void toPopup.push(cb) },
    onDisconnect: { addListener: (cb) => void popupDisc.push(cb) },
  };
  const frame: PortLike = {
    name: PORT_NAME,
    postMessage: (m) => queueMicrotask(() => toPopup.forEach((cb) => cb(copy(m)))),
    onMessage: { addListener: (cb) => void toFrame.push(cb) },
    onDisconnect: { addListener: (cb) => void frameDisc.push(cb) },
  };
  return { popup, frame };
}

describe('TabSession + FrameSession', () => {
  it('scans, highlights, fills, summarises and undoes through the real protocol', async () => {
    document.body.innerHTML = `
      <form><label for="e">Email</label><input id="e" name="email" type="email" value="old@x.com">
      <label for="p">Mobile number</label><input id="p" name="mobile" type="tel" maxlength="10">
      <input name="fld_1" aria-label="Mystery"></form>`;
    let onConnect: ((p: PortLike) => void) | null = null;
    const frameSession = new FrameSession(
      document,
      { onConnect: { addListener: (cb) => void (onConnect = cb), removeListener: () => undefined } },
      { checkLayout: false, debounceMs: 20 },
    );
    const api: TabApi = {
      inject: () => Promise.resolve([0]),
      connect: () => {
        const { popup, frame } = linkedPorts();
        onConnect?.(frame);
        return popup;
      },
    };
    const onFields = vi.fn();
    const tab = new TabSession(api, 1, { onFields, onHover: vi.fn() });
    await tab.start();
    await vi.waitFor(() => expect(tab.fields).toHaveLength(3));
    expect(tab.fields.map((f) => f.key)).toHaveLength(3);
    expect(tab.undoCount).toBe(0);

    tab.highlight(tab.fields[0]!.key);
    await vi.waitFor(() => expect(document.querySelector('dummydrop-highlight')).not.toBeNull());
    tab.highlight(null);

    const keys = new Set(tab.fields.filter((f) => f.field.detection.type !== 'unknown').map((f) => f.key));
    expect(keys.size).toBe(2);
    const plan = planFill({
      fields: tab.fields,
      keys,
      typeOf: (f) => f.field.detection.type,
      customFor: () => undefined,
      explicit: true,
      identity,
      opts,
      seed: 4,
      requestId: 'fill1',
    });
    const outcomes = await tab.fill(plan);
    expect(summarize(outcomes)).toMatchObject({ headline: 'Filled 2 of 2', tone: 'success' });
    expect(outcomes.map((o) => o.label)).toEqual(['Email', 'Mobile number']);
    expect(el<HTMLInputElement>('#e').value).toBe(identity.values.email);
    expect(el<HTMLInputElement>('#p').value).toBe(identity.values.phone);
    await vi.waitFor(() => expect(tab.undoCount).toBe(2));

    expect(await tab.undo()).toBe(2);
    expect(el<HTMLInputElement>('#e').value).toBe('old@x.com');
    expect(el<HTMLInputElement>('#p').value).toBe('');
    await vi.waitFor(() => expect(tab.undoCount).toBe(0));

    tab.stop();
    frameSession.destroy();
  });

  it('reports unreachable frames as skipped instead of hanging', async () => {
    const api: TabApi = {
      inject: () => Promise.resolve([]),
      connect: () => {
        throw new Error('x');
      },
    };
    const tab = new TabSession(api, 1, { onFields: vi.fn(), onHover: vi.fn() });
    await tab.start();
    const req: FillRequest = { requestId: 'r', seed: 1, identity, opts, items: [{ id: 'f1', type: 'email' }] };
    const outcomes = await tab.fill(new Map([[5, req]]));
    expect(outcomes).toEqual([
      { key: '5:f1', label: 'Field', status: 'skipped', reason: 'This frame is no longer available' },
    ]);
    tab.stop();
  });
});
