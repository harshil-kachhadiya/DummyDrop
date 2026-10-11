import { afterEach, describe, expect, it, vi } from 'vitest';
import { PORT_NAME, type FromFrame, type ToFrame } from '../../src/core/messaging/protocol';
import {
  blockedFrameOrigins,
  FieldScanner,
  FrameSession,
  type PortLike,
  type ScannedField,
} from '../../src/core/scanner';

function mount(html: string): Document {
  document.body.innerHTML = html;
  return document;
}

const scan = (opts = {}): ScannedField[] => new FieldScanner(document, { checkLayout: false, ...opts }).scan();
const byLabel = (fields: ScannedField[], label: string): ScannedField => {
  const f = fields.find((x) => x.label === label);
  if (!f) throw new Error(`no field labelled ${label}: ${fields.map((x) => x.label).join(', ')}`);
  return f;
};

afterEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll('dummydrop-highlight').forEach((n) => n.remove());
});

describe('FieldScanner', () => {
  it('finds standard controls with labels, detected types and constraints', () => {
    mount(`
      <form>
        <label for="e">Email address</label><input id="e" type="email" required maxlength="60">
        <label>Phone <input name="phone" type="tel" pattern="[6-9]\\d{9}" minlength="10"></label>
        <label for="n">Name</label><input id="n" name="name">
        <textarea name="message" aria-label="Message"></textarea>
        <select name="country" aria-label="Country"><option value="">Select country</option><option value="IN">India</option></select>
        <input type="hidden" name="csrf" value="x">
        <input type="submit" value="Go">
        <input type="text" name="disabled_one" disabled>
        <input type="text" name="ro" readonly>
        <input type="search" name="q">
      </form>`);
    const fields = scan();
    expect(fields.map((f) => f.label)).toEqual(['Email address', 'Phone', 'Name', 'Message', 'Country']);
    const email = byLabel(fields, 'Email address');
    expect(email.detection.type).toBe('email');
    expect(email.constraints).toMatchObject({ maxLength: 60, required: true });
    const phone = byLabel(fields, 'Phone');
    expect(phone.detection.type).toBe('phone');
    expect(phone.constraints).toMatchObject({ pattern: '[6-9]\\d{9}', minLength: 10 });
    expect(byLabel(fields, 'Name').detection.type).toBe('fullName');
    expect(byLabel(fields, 'Message').detection.type).toBe('longText');
    const country = byLabel(fields, 'Country');
    expect(country.kind).toBe('select');
    expect(country.options?.[0]).toMatchObject({ placeholder: true });
    expect(country.options?.[1]).toMatchObject({ value: 'IN', label: 'India' });
  });

  it('resolves aria-labelledby and nearby table-cell text', () => {
    mount(`
      <span id="lbl">Company name</span><input aria-labelledby="lbl" name="x1">
      <table><tr><td>Mobile number</td><td><input name="fld_9"></td></tr></table>`);
    const fields = scan();
    expect(fields[0]?.label).toBe('Company name');
    expect(fields[0]?.detection.type).toBe('company');
    expect(fields[1]?.detection.type).toBe('phone');
  });

  it('skips hidden controls (display, visibility, hidden attr, hidden ancestor)', () => {
    mount(`
      <input name="a" style="display:none">
      <input name="b" style="visibility:hidden">
      <input name="c" hidden>
      <div style="display:none"><input name="d"></div>
      <input name="e_visible" placeholder="Email">`);
    expect(scan().map((f) => f.name)).toEqual(['e_visible']);
  });

  it('groups radios into one field and lists options', () => {
    mount(`
      <fieldset><legend>Gender</legend>
        <label><input type="radio" name="g" value="m"> Male</label>
        <label><input type="radio" name="g" value="f"> Female</label>
      </fieldset>
      <input type="checkbox" name="terms" id="t"><label for="t">I accept the terms</label>`);
    const fields = scan();
    expect(fields).toHaveLength(2);
    const radio = byLabel(fields, 'Gender');
    expect(radio.kind).toBe('radio');
    expect(radio.options?.map((o) => o.label)).toEqual(['Male', 'Female']);
    const box = byLabel(fields, 'I accept the terms');
    expect(box.kind).toBe('checkbox');
    expect(box.detection.needsReview).toBe(false);
  });

  it('pierces open shadow DOM, including nested roots', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<label>Email <input name="email"></label><div id="inner"></div>`;
    const inner = root.getElementById('inner') as HTMLElement;
    inner.attachShadow({ mode: 'open' }).innerHTML = `<input name="last_name" placeholder="Last name">`;
    const fields = scan();
    expect(fields.map((f) => f.detection.type).sort()).toEqual(['email', 'lastName']);
  });

  it('picks up contenteditable regions but not nested ones', () => {
    mount(`<div contenteditable="true" aria-label="Write a comment"><div contenteditable="true">x</div></div>
           <div contenteditable="false"></div>`);
    const fields = scan();
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({ kind: 'contenteditable', hasValue: true });
    expect(fields[0]?.detection.type).toBe('longText');
  });

  it('gives every scanner its own id space, so keys cannot collide across pages or tabs', () => {
    mount('<input name="email">');
    const a = new FieldScanner(document, { checkLayout: false }).scan();
    const b = new FieldScanner(document, { checkLayout: false }).scan();
    expect(a[0]?.id).toBeTruthy();
    expect(a[0]?.id).not.toBe(b[0]?.id);
  });

  it('keeps ids stable across re-scans and reports hasValue', () => {
    mount(`<input name="email" value="a@b.co"><input name="phone" type="tel">`);
    const s = new FieldScanner(document, { checkLayout: false });
    const first = s.scan();
    const second = s.scan();
    expect(second.map((f) => f.id)).toEqual(first.map((f) => f.id));
    expect(first.map((f) => f.hasValue)).toEqual([true, false]);
  });

  it('flags risky banking / login fields', () => {
    mount(`<label>Net Banking Customer ID <input name="cid"></label>
           <input type="password" autocomplete="current-password" aria-label="Password">`);
    expect(scan().map((f) => f.risk)).toEqual(['banking', 'login']);
  });

  it('gives a fallback label and a stable fingerprint', () => {
    mount(`<input name="billing[first_name]"><input id="input-26">`);
    const [a, b] = scan();
    expect(a?.label).toBe('Billing first name');
    expect(a?.fingerprint).toBe('text|n:billing[first_name]');
    expect(b?.label).toBe('Unlabeled field');
  });

  it('prefers neighbouring label text over a sample-data placeholder', () => {
    mount(`<div class="row"><div>Email</div><div><input name="x1" placeholder="name@example.com"></div></div>
           <div class="row"><div>Search term</div><div><input name="x2" placeholder="Type a keyword"></div></div>`);
    expect(scan().map((f) => f.label)).toEqual(['Email', 'Type a keyword']);
  });

  it('orders fields in document order', () => {
    mount(`<input name="b" aria-label="B"><div id="x"></div><input name="a" aria-label="A">`);
    expect(scan().map((f) => f.label)).toEqual(['B', 'A']);
  });

  it('re-scans (debounced) when a form appears after load, including inside shadow roots', async () => {
    mount(`<div id="app"></div>`);
    const s = new FieldScanner(document, { checkLayout: false, debounceMs: 20 });
    s.scan();
    const cb = vi.fn();
    s.onChange(cb);
    const app = document.getElementById('app') as HTMLElement;
    const host = document.createElement('div');
    app.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    app.insertAdjacentHTML('beforeend', '<input name="email">');
    await vi.waitFor(() => expect(cb).toHaveBeenCalledTimes(1));
    s.scan(); // observes the new shadow root
    root.innerHTML = '<input name="phone" type="tel">';
    await vi.waitFor(() => expect(cb).toHaveBeenCalledTimes(2));
    expect(s.scan().map((f) => f.name)).toEqual(['email', 'phone']);
    s.destroy();
  });

  it('maps an element or its label back to the field id', () => {
    mount(`<label for="e">Email</label><input id="e" name="email"><span id="other">x</span>`);
    const s = new FieldScanner(document, { checkLayout: false });
    const [f] = s.scan();
    expect(s.idForElement(document.getElementById('e'))).toBe(f?.id);
    expect(s.idForElement(document.querySelector('label'))).toBe(f?.id);
    expect(s.idForElement(document.getElementById('other'))).toBeNull();
  });
});

// ---- session / port protocol ----

class FakePort implements PortLike {
  name = PORT_NAME;
  sent: FromFrame[] = [];
  private msgCbs: ((m: ToFrame) => void)[] = [];
  private discCbs: (() => void)[] = [];
  onMessage = { addListener: (cb: (m: ToFrame) => void) => void this.msgCbs.push(cb) };
  onDisconnect = { addListener: (cb: () => void) => void this.discCbs.push(cb) };
  postMessage(m: FromFrame): void {
    this.sent.push(m);
  }
  fromPopup(m: ToFrame): void {
    this.msgCbs.forEach((cb) => cb(m));
  }
  disconnect(): void {
    this.discCbs.forEach((cb) => cb());
  }
}

function makeSession() {
  let handler: ((p: PortLike) => void) | null = null;
  const source = {
    onConnect: {
      addListener: (cb: (p: PortLike) => void) => void (handler = cb),
      removeListener: () => void (handler = null),
    },
  };
  const session = new FrameSession(document, source, { checkLayout: false, debounceMs: 20 });
  const connect = (): FakePort => {
    const port = new FakePort();
    handler?.(port);
    return port;
  };
  return { session, connect };
}

describe('FrameSession', () => {
  it('replies to scan with fields and pushes updates when the page changes', async () => {
    mount(`<input name="email">`);
    const { session, connect } = makeSession();
    const port = connect();
    port.fromPopup({ t: 'scan' });
    expect(port.sent[0]).toMatchObject({ t: 'fields' });
    expect((port.sent[0] as Extract<FromFrame, { t: 'fields' }>).fields).toHaveLength(1);

    document.body.insertAdjacentHTML('beforeend', '<input name="phone" type="tel">');
    await vi.waitFor(() => expect(port.sent.length).toBe(2));
    expect((port.sent[1] as Extract<FromFrame, { t: 'fields' }>).fields).toHaveLength(2);
    session.destroy();
  });

  it('ignores ports with a different name', () => {
    mount(`<input name="email">`);
    const { session, connect } = makeSession();
    const port = new FakePort();
    port.name = 'other';
    // connect() uses the right name; emulate a foreign port directly
    const handlerPort = connect();
    handlerPort.name = PORT_NAME;
    expect(port.sent).toHaveLength(0);
    session.destroy();
  });

  it('highlights inside a shadow-DOM overlay and clears on null and on disconnect', () => {
    mount(`<input name="email" id="e">`);
    const { session, connect } = makeSession();
    const port = connect();
    port.fromPopup({ t: 'scan' });
    const id = (port.sent[0] as Extract<FromFrame, { t: 'fields' }>).fields[0]!.id;
    (document.getElementById('e') as HTMLElement).scrollIntoView = vi.fn();

    port.fromPopup({ t: 'highlight', id });
    const host = document.querySelector('dummydrop-highlight') as HTMLElement;
    expect(host).not.toBeNull();
    // Closed shadow root: page scripts cannot reach the box.
    expect(host.shadowRoot).toBeNull();
    expect(document.getElementById('e')!.scrollIntoView).toHaveBeenCalled();

    port.fromPopup({ t: 'highlight', id: null });
    port.disconnect();
    session.destroy();
    expect(document.querySelector('dummydrop-highlight')).toBeNull();
  });

  it('does not rescan because of its own highlight overlay', async () => {
    mount(`<input name="email" id="e">`);
    const { session, connect } = makeSession();
    const port = connect();
    port.fromPopup({ t: 'scan' });
    const id = (port.sent[0] as Extract<FromFrame, { t: 'fields' }>).fields[0]!.id;
    (document.getElementById('e') as HTMLElement).scrollIntoView = vi.fn();
    port.fromPopup({ t: 'highlight', id });
    await new Promise((r) => setTimeout(r, 120));
    expect(port.sent).toHaveLength(1);
    session.destroy();
  });

  it('reports page hover over a field (and its label) to the popup', async () => {
    mount(`<label for="e">Email</label><input id="e" name="email"><p id="p">text</p>`);
    const { session, connect } = makeSession();
    const port = connect();
    port.fromPopup({ t: 'scan' });
    const id = (port.sent[0] as Extract<FromFrame, { t: 'fields' }>).fields[0]!.id;

    document.getElementById('e')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await vi.waitFor(() => expect(port.sent.at(-1)).toEqual({ t: 'hover', id }));
    document.getElementById('p')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await vi.waitFor(() => expect(port.sent.at(-1)).toEqual({ t: 'hover', id: null }));

    port.disconnect(); // popup closed: hover listeners removed
    const before = port.sent.length;
    document.getElementById('e')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
    expect(port.sent.length).toBe(before);
    session.destroy();
  });
});

describe('cross-origin iframes', () => {
  /** jsdom gives every iframe an empty document; real cross-origin frames expose null. */
  const makeOpaque = (frame: HTMLIFrameElement): void => {
    Object.defineProperty(frame, 'contentDocument', { get: () => null });
  };

  it('reports visible iframes from other origins (once per origin)', () => {
    mount(`
      <iframe id="a" src="https://pay.example.net/card"></iframe>
      <iframe id="b" src="https://pay.example.net/other"></iframe>
      <iframe id="c" src="https://widgets.example.org/form"></iframe>
      <iframe id="d" src="/same-origin-page"></iframe>
      <iframe id="e" src="about:blank"></iframe>
      <iframe id="f" srcdoc="<p>hi</p>"></iframe>
      <iframe id="g" src="https://hidden.example.com/x" style="display:none"></iframe>
      <iframe id="h" src="javascript:void(0)"></iframe>`);
    for (const id of ['a', 'b', 'c', 'g', 'h']) makeOpaque(document.getElementById(id) as HTMLIFrameElement);
    expect(blockedFrameOrigins(document, false).sort()).toEqual([
      'https://pay.example.net',
      'https://widgets.example.org',
    ]);
  });

  it('ignores same-origin frames that are reachable', () => {
    mount('<iframe src="http://localhost:3000/x"></iframe>');
    expect(blockedFrameOrigins(document, false)).toEqual([]);
  });

  it('travels with the fields message', () => {
    mount('<input name="email"><iframe id="a" src="https://pay.example.net/card"></iframe>');
    makeOpaque(document.getElementById('a') as HTMLIFrameElement);
    expect(new FieldScanner(document, { checkLayout: false }).blockedFrames()).toEqual(['https://pay.example.net']);
  });
});
