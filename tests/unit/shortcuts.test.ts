import { afterEach, describe, expect, it } from 'vitest';
import { fillAllKeys, nextFieldKey, withoutCardFields } from '../../src/core/app';
import { fieldKey, type TrackedField } from '../../src/core/fill';
import { FieldScanner } from '../../src/core/scanner';

function track(html: string): TrackedField[] {
  document.body.innerHTML = html;
  return new FieldScanner(document, { checkLayout: false })
    .scan()
    .map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
}

afterEach(() => {
  document.body.innerHTML = '';
});

const FORM = `
  <label for="a">First name</label><input id="a" name="first_name">
  <label for="b">Email</label><input id="b" type="email" name="email">
  <label for="c">Mystery</label><input id="c" name="zzz_unknown_77">
  <label for="d">Phone</label><input id="d" type="tel" name="phone">
  <label for="e"><input id="e" type="checkbox"> I agree to the terms</label>`;

describe('the next field to fill by keyboard', () => {
  it('walks the form in page order, skipping fields that already have a value', () => {
    const label = (fields: TrackedField[], key: string | null) => fields.find((f) => f.key === key)?.field.label;
    const first = track(FORM);
    expect(label(first, nextFieldKey(first, undefined))).toBe('First name');
    const second = track(FORM.replace('name="first_name"', 'name="first_name" value="Aarav"'));
    expect(label(second, nextFieldKey(second, undefined))).toBe('Email');
  });

  it('skips fields of unknown type, checkboxes, radios and sign-in fields', () => {
    const fields = track(`
      <label for="m">Mystery</label><input id="m" name="zzz_unknown_77">
      <label><input type="checkbox"> I agree</label>
      <label><input type="radio" name="r"> One</label><label><input type="radio" name="r"> Two</label>
      <label for="pw">Password</label><input id="pw" type="password" name="password" autocomplete="current-password">
      <label for="e">Email</label><input id="e" type="email">`);
    const next = nextFieldKey(fields, undefined);
    expect(fields.find((f) => f.key === next)?.field.label).toBe('Email');
  });

  it('includes unclear fields when guessing is on, or when a value was recorded for them', () => {
    const fields = track(`<label for="m">Mystery</label><input id="m" name="zzz_unknown_77">`);
    expect(nextFieldKey(fields, undefined, false)).toBeNull();
    expect(nextFieldKey(fields, undefined, true)).toBe(fields[0]!.key);
    expect(nextFieldKey(fields, undefined, false, { [fields[0]!.field.fingerprint]: 'X1' })).toBe(fields[0]!.key);
  });

  it('returns null when nothing is left, and honours a type you chose for an unclear field', () => {
    const fields = track(`<label for="m">Mystery</label><input id="m" name="zzz_unknown_77">`);
    expect(nextFieldKey(fields, undefined)).toBeNull();
    expect(nextFieldKey(fields, { [fields[0]!.field.fingerprint]: 'city' })).toBe(fields[0]!.key);
    expect(nextFieldKey([], undefined)).toBeNull();
  });
});

describe('card fields behind the one-time warning', () => {
  const CARDS = `
    <label for="n">Card number</label><input id="n" name="cardnumber">
    <label for="c">CVV</label><input id="c" name="cvv">
    <label for="e">Email</label><input id="e" type="email">`;

  it('removes card fields from a set of keys, and keeps the rest', () => {
    const fields = track(CARDS);
    const all = fillAllKeys(fields, undefined, false);
    expect(all.size).toBe(3);
    const safe = withoutCardFields(fields, all, undefined);
    expect([...safe].map((k) => fields.find((f) => f.key === k)?.field.label)).toEqual(['Email']);
  });

  it('keeps fields filled as one of your own, even when the label says card', () => {
    const fields = track(CARDS);
    const choices = { [fields[0]!.field.fingerprint]: 'custom:mine' as const };
    const safe = withoutCardFields(fields, new Set([fields[0]!.key]), choices);
    expect(safe.size).toBe(1);
  });
});
