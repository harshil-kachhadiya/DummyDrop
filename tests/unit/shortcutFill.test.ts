import { afterEach, describe, expect, it } from 'vitest';
import { fillFromKeyboard, type ShortcutContext } from '../../src/core/app';
import { TabSession } from '../../src/core/messaging';
import { normalizeSettings } from '../../src/core/storage';
import { createTestEnv, type TestEnv } from './helpers/popupEnv';

let current: TestEnv | null = null;
let session: TabSession | null = null;

async function start(html: string, settings: Record<string, unknown> = {}) {
  current = createTestEnv({ html });
  const page = current.page;
  // jsdom never gives an iframe the window focus.
  page.hasFocus = () => true;
  session = new TabSession(current.env.tabApi, 1, { onFields: () => undefined, onHover: () => undefined });
  await session.start();
  const ctx: ShortcutContext = {
    host: 'example.com',
    settings: normalizeSettings(settings),
    remembered: undefined,
  };
  const input = (name: string): HTMLInputElement => page.querySelector(`[name=${name}]`) as HTMLInputElement;
  return { page, input, session, ctx };
}

afterEach(() => {
  session?.stop();
  current?.destroy();
  current = null;
});

const FORM = `
  <input name="email" type="email">
  <input name="password" type="password" aria-label="Password">
  <input name="confirm" type="password" aria-label="Confirm password">
  <button>Send</button>`;

describe('fill the focused field (Alt+Z)', () => {
  it('fills only that field and leaves the cursor in it', async () => {
    const t = await start(FORM);
    t.input('email').focus();
    expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBe(1);
    expect(t.input('email').value).toMatch(/@/);
    expect(t.input('password').value).toBe('');
    expect(t.page.activeElement).toBe(t.input('email'));
  });

  it('fills fields one at a time with values that belong together', async () => {
    const t = await start(FORM);
    for (const name of ['password', 'confirm']) {
      t.input(name).focus();
      expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBe(1);
    }
    expect(t.input('password').value).not.toBe('');
    expect(t.input('confirm').value).toBe(t.input('password').value);
  });

  it('does nothing when the cursor is not in a field', async () => {
    const t = await start(FORM);
    expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBeNull();
    t.page.querySelector('button')!.focus();
    expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBeNull();
    expect(t.input('email').value).toBe('');
  });

  it('ignores a frame that no longer has the focus', async () => {
    const t = await start(FORM);
    t.input('email').focus();
    t.page.hasFocus = () => false;
    expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBeNull();
  });

  it('finds the field inside open shadow DOM', async () => {
    const t = await start('<div id="h"></div>');
    const root = t.page.getElementById('h')!.attachShadow({ mode: 'open' });
    root.innerHTML = '<input name="city" aria-label="City">';
    t.session.rescan();
    const input = root.querySelector('input')!;
    input.focus();
    expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBe(1);
    expect(input.value).not.toBe('');
  });

  it('uses the active profile', async () => {
    const t = await start(FORM, {
      profiles: [{ id: 'p', name: 'Demo', values: { email: 'demo@example.com' } }],
      activeProfileId: 'p',
    });
    t.input('email').focus();
    await fillFromKeyboard(t.session, 'field', t.ctx);
    expect(t.input('email').value).toBe('demo@example.com');
  });

  it('leaves card fields alone until the card warning was accepted', async () => {
    const card = '<input name="card" autocomplete="cc-number" aria-label="Card number">';
    const before = await start(card);
    before.input('card').focus();
    expect(await fillFromKeyboard(before.session, 'field', before.ctx)).toBeNull();
    expect(before.input('card').value).toBe('');
    before.session.stop();
    current?.destroy();
    const after = await start(card, { cardWarningAck: true });
    after.input('card').focus();
    expect(await fillFromKeyboard(after.session, 'field', after.ctx)).toBe(1);
  });
});

describe('fill all (Alt+A)', () => {
  it('fills every field but still leaves real sign-in fields alone', async () => {
    const t = await start(`${FORM}<input name="cust" aria-label="Net banking customer ID">`);
    await new Promise((r) => setTimeout(r, 0));
    expect(await fillFromKeyboard(t.session, 'all', t.ctx)).toBe(3);
    expect(t.input('cust').value).toBe('');
    t.input('cust').focus();
    expect(await fillFromKeyboard(t.session, 'field', t.ctx)).toBe(1);
  });
});

describe('your own choices with the shortcuts', () => {
  it('leaves a field you set to Skip empty', async () => {
    const t = await start('<input name="city" aria-label="City"><input name="zz" aria-label="Zzz">');
    const field = t.session.fields.find((f) => f.field.name === 'city')!.field;
    const ctx = { ...t.ctx, remembered: { [field.fingerprint]: 'unknown' as const } };
    await fillFromKeyboard(t.session, 'all', ctx);
    expect(t.input('city').value).toBe('');
    expect(t.input('zz').value).not.toBe('');
  });

  it('recognises your own field by a keyword written like empId', async () => {
    const t = await start('<input name="empId">', {
      customFields: [{ id: 'emp', name: 'Staff', keywords: ['empId'], values: ['E-1001'], mode: 'mine' }],
    });
    await fillFromKeyboard(t.session, 'all', t.ctx);
    expect(t.input('empId').value).toBe('E-1001');
  });
});
