import { afterEach, describe, expect, it } from 'vitest';
import { learnedFor, learnedType, recordChoice, resolveChoices, wordingKey } from '../../src/core/app';
import { fieldKey, type TrackedField } from '../../src/core/fill';
import { FieldScanner } from '../../src/core/scanner';
import {
  LEARNED_LIMITS,
  LearnedStore,
  memoryKV,
  normalizeLearned,
  SettingsStore,
  type Learned,
} from '../../src/core/storage';

function track(html: string): TrackedField[] {
  document.body.innerHTML = html;
  return new FieldScanner(document, { checkLayout: false })
    .scan()
    .map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('wording', () => {
  it('reduces a label to its words, ignoring case, digits and punctuation', () => {
    expect(wordingKey('Employee Code *')).toBe('employee code');
    expect(wordingKey('employeeCode 2')).toBe('employee code');
    expect(wordingKey('Staff_Ref')).toBe('staff ref');
  });

  it('refuses labels that say nothing useful', () => {
    for (const bad of ['', 'ab', '12', 'Unlabeled field', 'Choice', 'x'.repeat(80)])
      expect(wordingKey(bad), bad).toBeNull();
  });
});

describe('what has been learned', () => {
  it('needs two different sites to agree before it is trusted', () => {
    let l: Learned = {};
    l = recordChoice(l, 'a.example.com', 'staff ref', 'city');
    expect(learnedType(l, 'staff ref')).toBeNull();
    l = recordChoice(l, 'A.example.com', 'staff ref', 'city'); // the same site again counts once
    expect(learnedType(l, 'staff ref')).toBeNull();
    l = recordChoice(l, 'www.b.example.org', 'staff ref', 'city');
    expect(learnedType(l, 'staff ref')).toBe('city');
    expect(l['staff ref']?.city).toEqual(['a.example.com', 'b.example.org']);
  });

  it('is not trusted while sites disagree, and the larger group wins once it is bigger', () => {
    let l: Learned = {};
    l = recordChoice(l, 'a.com', 'ref', 'city');
    l = recordChoice(l, 'b.com', 'ref', 'city');
    l = recordChoice(l, 'c.com', 'ref', 'state');
    l = recordChoice(l, 'd.com', 'ref', 'state');
    expect(learnedType(l, 'ref')).toBeNull(); // 2 to 2
    l = recordChoice(l, 'e.com', 'ref', 'state');
    expect(learnedType(l, 'ref')).toBe('state');
  });

  it('moves a site when the user changes their mind, and forgets it when they take the choice back', () => {
    let l: Learned = {};
    for (const h of ['a.com', 'b.com']) l = recordChoice(l, h, 'ref', 'city');
    l = recordChoice(l, 'b.com', 'ref', 'state');
    expect(l.ref).toEqual({ city: ['a.com'], state: ['b.com'] });
    l = recordChoice(l, 'a.com', 'ref', null);
    l = recordChoice(l, 'b.com', 'ref', null);
    expect(l).toEqual({});
  });

  it('never learns "no type", and does not change the memory it was given', () => {
    const before: Learned = { ref: { city: ['a.com'] } };
    const after = recordChoice(before, 'b.com', 'ref', 'unknown');
    expect(after).toEqual({ ref: { city: ['a.com'] } });
    expect(before).toEqual({ ref: { city: ['a.com'] } });
    expect(recordChoice(before, 'c.com', 'ref', 'city')).not.toBe(before);
  });

  it('stays bounded', () => {
    let l: Learned = {};
    for (let i = 0; i < LEARNED_LIMITS.wordings + 25; i++)
      l = recordChoice(
        l,
        'a.com',
        `word ${String.fromCharCode(97 + (i % 26))}${'x'.repeat(i % 7)}${'y'.repeat(Math.floor(i / 7))}`,
        'city',
      );
    expect(Object.keys(l).length).toBeLessThanOrEqual(LEARNED_LIMITS.wordings);
    let h: Learned = {};
    for (let i = 0; i < 30; i++) h = recordChoice(h, `s${i}.com`, 'ref', 'city');
    expect(h.ref?.city).toHaveLength(LEARNED_LIMITS.hostsPerType);
    expect(h.ref?.city?.at(-1)).toBe('s29.com');
  });

  it('cleans damaged storage', () => {
    expect(
      normalizeLearned({
        ok: { city: ['a.com', 'a.com', 5, ''] },
        'unknown-type': { unknown: ['a.com'], nope: ['a.com'] },
        bad: 'text',
        empty: { city: [] },
        '': { city: ['a.com'] },
      }),
    ).toEqual({ ok: { city: ['a.com'] } });
    expect(normalizeLearned(null)).toEqual({});
    expect(normalizeLearned([1, 2])).toEqual({});
  });
});

describe('applying it', () => {
  const UNSURE = `<label for="s">Staff ref</label><input id="s" name="zzz_unknown_77">`;
  const learned: Learned = { 'staff ref': { city: ['a.com', 'b.com'] } };

  it('settles a field DummyDrop was unsure about', () => {
    const fields = track(UNSURE);
    expect(learnedFor(fields[0]!, learned)).toBe('city');
    expect(resolveChoices(fields, undefined, [], learned)?.[fields[0]!.field.fingerprint]).toBe('city');
  });

  it('leaves a confidently detected field alone, even if the wording was taught', () => {
    const fields = track(`<label for="e">Email</label><input id="e" type="email" name="email">`);
    expect(learnedFor(fields[0]!, { email: { city: ['a.com', 'b.com'] } })).toBeNull();
  });

  it("yields to this site's own choice and to your own fields", () => {
    const fields = track(UNSURE);
    const fp = fields[0]!.field.fingerprint;
    expect(resolveChoices(fields, { [fp]: 'state' }, [], learned)?.[fp]).toBe('state');
    const own = { id: 'e1', name: 'Staff', keywords: ['staff ref'], values: ['S-1'], mode: 'mine' as const };
    expect(resolveChoices(fields, undefined, [own], learned)?.[fp]).toBe('custom:e1');
  });

  it('does nothing without lessons, or when one site has only just taught it', () => {
    const fields = track(UNSURE);
    expect(learnedFor(fields[0]!, undefined)).toBeNull();
    expect(learnedFor(fields[0]!, { 'staff ref': { city: ['a.com'] } })).toBeNull();
  });
});

describe('storage', () => {
  it('saves, notifies, forgets when empty, and is cleared by reset', async () => {
    const kv = memoryKV();
    const store = new LearnedStore(kv);
    const seen: number[] = [];
    store.subscribe((l) => seen.push(Object.keys(l).length));
    await store.update((l) => recordChoice(l, 'a.com', 'ref', 'city'));
    await store.update((l) => recordChoice(l, 'b.com', 'ref', 'city'));
    expect(await store.load()).toEqual({ ref: { city: ['a.com', 'b.com'] } });
    expect(seen).toEqual([1, 1]);
    await new SettingsStore(kv).reset();
    expect(await store.load()).toEqual({});
    expect(await kv.get('dd:learned')).toBeUndefined();
    await store.update((l) => recordChoice(recordChoice(l, 'a.com', 'x y', 'city'), 'a.com', 'x y', null));
    expect(await kv.get('dd:learned')).toBeUndefined();
  });
});
