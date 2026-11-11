import { afterEach, describe, expect, it } from 'vitest';
import { fillAllKeys, isDefaultSelected, nextFieldKey } from '../../src/core/app';
import { fieldKey, type TrackedField } from '../../src/core/fill';
import { FieldScanner } from '../../src/core/scanner';

function track(html: string): TrackedField[] {
  document.body.innerHTML = html;
  return new FieldScanner(document, { checkLayout: false })
    .scan()
    .map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
}
const byLabel = (fields: TrackedField[], label: string): TrackedField => {
  const f = fields.find((x) => x.field.label === label);
  if (!f) throw new Error(`no ${label}: ${fields.map((x) => x.field.label).join(', ')}`);
  return f;
};

afterEach(() => {
  document.body.innerHTML = '';
});

const FORM = `
  <label for="e">Email</label><input id="e" type="email" name="email">
  <input type="search" aria-label="Search the site" name="q">
  <input type="text" placeholder="Search..." id="s">
  <div role="search"><input type="text" aria-label="Find a product"></div>
  <label for="c">Enter Captcha</label><input id="c" name="captcha_code">
  <label for="m">Mystery</label><input id="m" name="zzz_unknown_77">
  <label for="d">Pick a date</label><input id="d" type="date" name="d1">`;

describe('fields that are never guessed at', () => {
  it('marks search boxes and captchas, and leaves ordinary fields alone', () => {
    const fields = track(FORM);
    // (a real type=search input is not listed at all)
    expect(fields.some((x) => x.field.label === 'Search the site')).toBe(false);
    expect(byLabel(fields, 'Search...').field.skipGuess).toBe('search');
    expect(byLabel(fields, 'Find a product').field.skipGuess).toBe('search');
    expect(byLabel(fields, 'Enter Captcha').field.skipGuess).toBe('captcha');
    expect(byLabel(fields, 'Email').field.skipGuess).toBeUndefined();
    expect(byLabel(fields, 'Mystery').field.skipGuess).toBeUndefined();
    expect(byLabel(fields, 'Pick a date').field.skipGuess).toBeUndefined();
  });

  it('does not mistake words that merely contain "search"', () => {
    const fields = track(
      `<label for="r">Research field</label><input id="r" name="research"><label for="q">Query rate</label><input id="q" name="qr">`,
    );
    expect(byLabel(fields, 'Research field').field.skipGuess).toBeUndefined();
  });

  it('keeps them out of Fill all even when guessing is on, but still guesses at a genuinely unclear field', () => {
    const fields = track(FORM);
    const keys = fillAllKeys(fields, undefined, true);
    const labels = [...keys].map((k) => fields.find((f) => f.key === k)!.field.label);
    expect(labels).toContain('Mystery');
    expect(labels).toContain('Email');
    for (const skipped of ['Search...', 'Find a product', 'Enter Captcha']) {
      expect(labels, skipped).not.toContain(skipped);
    }
  });

  it('keeps them out of the next-field shortcut too', () => {
    const fields = track(
      `<input type="search" aria-label="Search the site"><label for="c">Enter Captcha</label><input id="c">`,
    );
    expect(nextFieldKey(fields, undefined, true)).toBeNull();
  });
});

describe('a captcha is never filled, even when it also looks like another type', () => {
  it('is left out of Fill all, the next-field shortcut and default ticks', () => {
    const fields = track(
      `<label for="p">Contact phone</label><input id="p" name="et_pb_contact_captcha_1" type="tel"><label for="e">Email</label><input id="e" type="email" name="email">`,
    );
    const captcha = fields.find((f) => f.field.name === 'et_pb_contact_captcha_1')!;
    expect(captcha.field.skipGuess).toBe('captcha');
    expect(fillAllKeys(fields, undefined, true).has(captcha.key)).toBe(false);
    expect(isDefaultSelected(captcha)).toBe(false);
    expect(fields.find((f) => f.key === nextFieldKey(fields, undefined, true))?.field.name).toBe('email');
  });
});

describe('date and time pickers', () => {
  it('are ticked by default, because the control says what it holds', () => {
    const fields = track(
      `<label for="a">Start</label><input id="a" type="date"><label for="t">At</label><input id="t" type="time"><label for="x">Mystery</label><input id="x" name="zzz_unknown_77">`,
    );
    expect(isDefaultSelected(byLabel(fields, 'Start'))).toBe(true);
    expect(isDefaultSelected(byLabel(fields, 'At'))).toBe(true);
    expect(isDefaultSelected(byLabel(fields, 'Mystery'))).toBe(false);
  });
});
