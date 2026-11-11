import { describe, expect, it } from 'vitest';
import { assessRisk, detectFieldType, normalize, type Signals } from '../../src/core/detection';
import { FIXTURES } from './detection.fixtures';

const sig = (partial: Partial<Signals>): Signals => ({ inputType: 'text', ...partial });

describe('normalize', () => {
  it('splits camelCase, snake_case, brackets and ASP.NET names', () => {
    expect(normalize('firstName')).toBe('first name');
    expect(normalize('billing[first_name]')).toBe('billing first name');
    expect(normalize('ctl00$MainContent$txtEmail')).toBe('ctl00 main content txt email');
    expect(normalize("Father's Name")).toBe('fathers name');
    expect(normalize(undefined)).toBe('');
  });
});

describe('field type detection fixtures', () => {
  it('has at least 200 samples', () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(200);
  });

  FIXTURES.forEach(([expected, signals], i) => {
    const desc = JSON.stringify(signals);
    it(`#${i + 1} ${expected} <- ${desc}`, () => {
      const d = detectFieldType(sig(signals));
      expect(
        d.type,
        `got ${d.type} (${d.confidence.toFixed(2)}) alt ${d.alternatives.slice(0, 2).map((a) => a.type)}`,
      ).toBe(expected);
    });
  });

  it('overall accuracy is 100% on the fixture set', () => {
    const wrong = FIXTURES.filter(([e, s]) => detectFieldType(sig(s)).type !== e);
    expect(wrong).toEqual([]);
  });
});

describe('confidence', () => {
  it('does not ask for review on clear fields (label plus name or autocomplete agree)', () => {
    const flagged = FIXTURES.filter(([expected, s]) => {
      if (expected === 'unknown') return false;
      const agreeing = [s.label, s.name, s.id, s.ariaLabel].filter(Boolean).length >= 2 || Boolean(s.autocomplete);
      return agreeing && detectFieldType(sig(s)).needsReview;
    }).map(([e, s]) => `${e} ${JSON.stringify(s)}`);
    expect(flagged).toEqual([]);
  });

  it('does not ask about a clear field that is described only by its placeholder or a bare "Name"', () => {
    for (const s of [
      { placeholder: 'First Name' },
      { placeholder: 'Last Name' },
      { placeholder: 'Email Address' },
      { label: 'Name' },
    ]) {
      expect(detectFieldType(sig({ inputType: 'text', ...s })).needsReview, JSON.stringify(s)).toBe(false);
    }
    // but a vague placeholder still gets asked about
    expect(detectFieldType(sig({ inputType: 'text', placeholder: 'Type here' })).needsReview).toBe(true);
  });

  it('is high for explicit signals and flags review for weak ones', () => {
    const strong = detectFieldType(sig({ inputType: 'email', name: 'email', label: 'Email', autocomplete: 'email' }));
    expect(strong.confidence).toBeGreaterThan(0.9);
    expect(strong.needsReview).toBe(false);

    const weak = detectFieldType(sig({ nearby: 'Contact' }));
    expect(weak.needsReview).toBe(true);

    const unknown = detectFieldType(sig({ name: 'fld_1' }));
    expect(unknown.type).toBe('unknown');
    expect(unknown.needsReview).toBe(true);
  });

  it('lowers confidence when two types compete', () => {
    const d = detectFieldType(sig({ label: 'Contact' }));
    expect(d.needsReview).toBe(true);
    const clean = detectFieldType(sig({ label: 'Phone number', name: 'phone' }));
    expect(clean.confidence).toBeGreaterThan(d.confidence);
  });

  it('exposes runner-up types for the manual dropdown', () => {
    const d = detectFieldType(sig({ name: 'user_email_or_phone', label: 'Email or phone' }));
    const types = [d.type, ...d.alternatives.map((a) => a.type)];
    expect(types).toContain('email');
    expect(types).toContain('phone');
  });
});

describe('risk assessment', () => {
  it('flags banking sign-in fields', () => {
    expect(assessRisk(sig({ label: 'Customer ID' }), 'username')).toBe('banking');
    expect(assessRisk(sig({ label: 'Net Banking Password', inputType: 'password' }), 'password')).toBe('banking');
    expect(assessRisk(sig({ label: 'ATM PIN' }), 'unknown')).toBe('banking');
  });
  it('flags current-password login fields', () => {
    expect(assessRisk(sig({ inputType: 'password', autocomplete: 'current-password' }), 'password')).toBe('login');
    expect(assessRisk(sig({ inputType: 'password', label: 'Current password' }), 'password')).toBe('login');
  });
  it('leaves normal signup fields alone', () => {
    expect(assessRisk(sig({ inputType: 'password', autocomplete: 'new-password' }), 'password')).toBeNull();
    expect(assessRisk(sig({ label: 'Email' }), 'email')).toBeNull();
  });
});
