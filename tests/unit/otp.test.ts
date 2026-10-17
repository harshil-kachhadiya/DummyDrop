import { afterEach, describe, expect, it } from 'vitest';
import { cleanCode, codeValues, otpTargets } from '../../src/core/app';
import { fieldKey, type TrackedField } from '../../src/core/fill';
import { FieldScanner } from '../../src/core/scanner';

function track(html: string): TrackedField[] {
  document.body.innerHTML = html;
  return new FieldScanner(document, { checkLayout: false })
    .scan()
    .map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
}
const boxes = (n: number, extra = 'type="text"') =>
  Array.from({ length: n }, (_, i) => `<input ${extra} maxlength="1" aria-label="Digit ${i + 1}">`).join('');

afterEach(() => {
  document.body.innerHTML = '';
});

describe('finding where a code goes', () => {
  it('finds a row of single-character boxes', () => {
    const fields = track(`<form>${boxes(6)}</form>`);
    expect(otpTargets(fields, undefined)).toEqual({ keys: fields.map((f) => f.key), split: true });
  });

  it('finds numeric and tel boxes too, and picks the first run on the page', () => {
    const fields = track(`${boxes(4, 'type="tel"')}<input name="x">${boxes(6)}`);
    expect(otpTargets(fields, undefined)?.keys).toHaveLength(4);
  });

  it('does not mistake a few single-character fields for a code', () => {
    expect(otpTargets(track(`${boxes(3)}`), undefined)).toBeNull();
    expect(otpTargets(track(`${boxes(9)}`), undefined)).toBeNull();
    expect(otpTargets(track(`${boxes(3)}<input name="mid">${boxes(3)}`), undefined)).toBeNull();
  });

  it('finds a single field recognised as a one-time code', () => {
    const fields = track(
      `<label for="o">Enter the OTP</label><input id="o" name="otp" maxlength="6"><input name="city" aria-label="City">`,
    );
    const t = otpTargets(fields, undefined);
    expect(t).toEqual({ keys: [fields[0]!.key], split: false });
  });

  it('returns null when the page has no code field', () => {
    expect(otpTargets(track(`<label for="e">Email</label><input id="e" type="email">`), undefined)).toBeNull();
    expect(otpTargets([], undefined)).toBeNull();
  });
});

describe('turning a typed code into values', () => {
  const split = { keys: ['a', 'b', 'c', 'd'], split: true };
  const single = { keys: ['x'], split: false };

  it('cleans spaces and dashes people paste', () => {
    expect(cleanCode(' 12 34-56 ')).toBe('123456');
  });

  it('gives each box one character, in order', () => {
    const r = codeValues('12-34', split);
    expect(r.ok && [...r.values]).toEqual([
      ['a', ['1']],
      ['b', ['2']],
      ['c', ['3']],
      ['d', ['4']],
    ]);
  });

  it('gives a single field the whole code', () => {
    const r = codeValues('123 456', single);
    expect(r.ok && [...r.values]).toEqual([['x', ['123456']]]);
  });

  it('explains what is wrong', () => {
    expect(codeValues('', single)).toEqual({ ok: false, message: 'Type or paste the code first.' });
    expect(codeValues('12$4', single)).toMatchObject({ ok: false, message: 'A code has only letters and numbers.' });
    expect(codeValues('123', split)).toEqual({
      ok: false,
      message: 'This page has 4 boxes, but the code has 3 characters.',
    });
  });
});
