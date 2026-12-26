import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  customValuesFor,
  effectiveType,
  fillAllKeys,
  matchCustomField,
  resolveChoices,
  targetsCardFields,
} from '../../src/core/app';
import { FillEngine, fieldKey, planFill, type TrackedField } from '../../src/core/fill';
import {
  DEFAULT_PASSWORD_RULES,
  generateIdentity,
  produceValue,
  Rng,
  type GeneratorOptions,
} from '../../src/core/generators';
import { FieldScanner } from '../../src/core/scanner';
import {
  applyImport,
  buildExport,
  memoryKV,
  normalizeSettings,
  normalizeSites,
  parseImport,
  serializeExport,
  SitesStore,
  type CustomField,
  type Settings,
} from '../../src/core/storage';

Element.prototype.scrollIntoView = vi.fn();

const NOW = Date.UTC(2026, 9, 11);
const opts: GeneratorOptions = {
  locale: 'IN',
  emailDomains: ['example.com'],
  password: DEFAULT_PASSWORD_RULES,
  now: NOW,
  fillUnknown: true,
};
const identity = generateIdentity(new Rng(5), opts);

const emp: CustomField = {
  id: 'emp1',
  name: 'Employee ID',
  keywords: ['emp id', 'employee number'],
  values: ['E-1001', 'E-1002'],
  mode: 'mine',
};
const policy: CustomField = {
  id: 'pol1',
  name: 'Policy number',
  keywords: ['policy'],
  values: ['P-77'],
  mode: 'randomMine',
};
const settingsWith = (customFields: CustomField[]): Settings => normalizeSettings({ onboarded: true, customFields });

afterEach(() => {
  document.body.innerHTML = '';
});

function track(html: string): TrackedField[] {
  document.body.innerHTML = html;
  return new FieldScanner(document, { checkLayout: false })
    .scan()
    .map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
}

describe('settings storage', () => {
  it('keeps well-formed fields and silently drops damaged ones', () => {
    const s = normalizeSettings({
      customFields: [
        emp,
        { ...emp, id: 'dup-id' }, // same name as the first
        { id: 'bad id!', name: 'X', keywords: [], values: [] },
        { id: 'n1', name: '   ' },
        {
          id: 'k1',
          name: 'Keywords',
          keywords: ['a', '  Ref   No ', 'ref no', 5],
          values: ['  v  ', '', 'v', 'w'],
          mode: 'weird',
        },
        'nonsense',
      ],
    });
    expect(s.customFields.map((c) => c.name)).toEqual(['Employee ID', 'Keywords']);
    expect(s.customFields[1]).toEqual({
      id: 'k1',
      name: 'Keywords',
      keywords: ['ref no'],
      values: ['v', 'w'],
      mode: 'mine',
    });
  });

  it('caps the number of fields and values', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: `f${i}`,
      name: `Field ${i}`,
      keywords: [],
      values: Array.from({ length: 80 }, (_, j) => `v${j}`),
      mode: 'mine',
    }));
    const s = normalizeSettings({ customFields: many });
    expect(s.customFields).toHaveLength(30);
    expect(s.customFields[0]?.values).toHaveLength(50);
  });

  it('remembers choices that point at your own fields', () => {
    expect(normalizeSites({ 'a.com': { fp1: 'custom:emp1', fp2: 'city', fp3: 'custom:bad id', fp4: 'nope' } })).toEqual(
      {
        'a.com': { fp1: 'custom:emp1', fp2: 'city' },
      },
    );
  });

  it('defaults to no fields of your own', () => {
    expect(normalizeSettings(undefined).customFields).toEqual([]);
  });
});

describe('matching a field by keyword', () => {
  it('matches the label or the name, whole words only, ignoring case and camelCase', () => {
    const [byLabel, byName, none, partial] = track(`
      <label for="a">Please enter your EMP ID</label><input id="a" />
      <label for="b">Number</label><input id="b" name="employeeNumber" />
      <label for="c">Nickname</label><input id="c" />
      <label for="d">Temp identity</label><input id="d" />`);
    expect(matchCustomField(byLabel!, [emp])?.id).toBe('emp1');
    expect(matchCustomField(byName!, [emp])?.id).toBe('emp1');
    expect(matchCustomField(none!, [emp])).toBeNull();
    expect(matchCustomField(partial!, [emp])).toBeNull(); // "temp id" is not "emp id"
  });

  it('never claims checkboxes or radio buttons', () => {
    const [box] = track(`<label><input type="checkbox" name="policy" /> Policy</label>`);
    expect(matchCustomField(box!, [policy])).toBeNull();
  });

  it('the first matching field wins', () => {
    const [f] = track(`<label for="a">Policy emp id</label><input id="a" />`);
    expect(matchCustomField(f!, [emp, policy])?.id).toBe('emp1');
    expect(matchCustomField(f!, [policy, emp])?.id).toBe('pol1');
  });
});

describe('choosing what a field is filled as', () => {
  it('your own field beats detection, and a choice you made by hand beats both', () => {
    const fields = track(`<label for="e">Employee number</label><input id="e" name="email" />`);
    const tf = fields[0]!;
    expect(tf.field.detection.type).toBe('employeeId'); // plain detection reads the label
    const auto = resolveChoices(fields, undefined, [emp]);
    expect(effectiveType(tf, auto)).toBe('custom:emp1');
    const manual = resolveChoices(fields, { [tf.field.fingerprint]: 'email' }, [emp]);
    expect(effectiveType(tf, manual)).toBe('email');
  });

  it('ignores a remembered choice for a field you deleted', () => {
    const fields = track(`<label for="x">Anything</label><input id="x" />`);
    const fp = fields[0]!.field.fingerprint;
    const out = resolveChoices(fields, { [fp]: 'custom:gone' }, [emp]);
    expect(effectiveType(fields[0]!, out)).toBe('unknown');
  });

  it('includes your fields in Fill all, and never treats one as a card field', () => {
    const fields = track(`<label for="e">Employee number</label><input id="e" />`);
    const choices = resolveChoices(fields, undefined, [emp]);
    expect([...fillAllKeys(fields, choices, false)]).toEqual([fields[0]!.key]);
    expect(targetsCardFields(fields, new Set([fields[0]!.key]), choices)).toBe(false);
  });
});

describe('values to fill', () => {
  it('uses the saved order, or a seeded shuffle, and nothing made up', () => {
    const s = settingsWith([emp, policy]);
    expect(customValuesFor('custom:emp1', s, 'settings', null, 1)).toEqual(['E-1001', 'E-1002']);
    expect(customValuesFor('custom:pol1', s, 'settings', null, 1)).toEqual(['P-77']);
    expect(customValuesFor('custom:gone', s, 'settings', null, 1)).toBeUndefined();
    const many = settingsWith([{ ...emp, values: ['a', 'b', 'c', 'd', 'e', 'f'], mode: 'randomMine' }]);
    const a = customValuesFor('custom:emp1', many, 'settings', null, 1);
    expect(a).toEqual(customValuesFor('custom:emp1', many, 'settings', null, 1));
    expect([...(a ?? [])].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    // The per-fill "dummy data" override does not apply: there is no dummy data for your own field.
    expect(customValuesFor('custom:emp1', s, 'dummy', null, 1)).toEqual(['E-1001', 'E-1002']);
  });

  it('is skipped with a reason when it has no values yet', () => {
    const empty = { ...emp, values: [] };
    const spec = { type: 'custom' as const, inputType: 'text', constraints: {} };
    const r = produceValue(
      spec,
      { identity, rng: new Rng(1), opts },
      customValuesFor('custom:emp1', settingsWith([empty]), 'settings', null, 1),
    );
    expect(r).toEqual({ ok: false, reason: 'This field has no saved values yet. Add some in the settings' });
  });

  it('takes the first value that fits the field limits, and says when none does', () => {
    const ctx = { identity, rng: new Rng(1), opts };
    const spec = (constraints: object) => ({ type: 'custom' as const, inputType: 'text', constraints });
    expect(produceValue(spec({ maxLength: 6 }), ctx, ['E-100123', 'E-1002'])).toEqual({ ok: true, value: 'E-1002' });
    expect(produceValue(spec({ maxLength: 2 }), ctx, ['E-1001'])).toEqual({
      ok: false,
      reason: "None of your saved values fit this field's limits",
    });
    expect(produceValue(spec({ pattern: '[0-9]+' }), ctx, ['abc', '123'])).toEqual({ ok: true, value: '123' });
  });

  it('fills number, date and dropdown fields from your values', () => {
    const ctx = { identity, rng: new Rng(1), opts };
    expect(
      produceValue({ type: 'custom', inputType: 'number', constraints: { min: '10', max: '99' } }, ctx, ['5', '42']),
    ).toEqual({ ok: true, value: '42' });
    expect(produceValue({ type: 'custom', inputType: 'number', constraints: {} }, ctx, ['abc'])).toMatchObject({
      ok: false,
    });
    expect(produceValue({ type: 'custom', inputType: 'date', constraints: {} }, ctx, ['21/07/2020'])).toEqual({
      ok: true,
      value: '2020-07-21',
    });
  });
});

describe('filling through the engine', () => {
  function run(html: string, own: CustomField[], extra: Record<string, string> = {}) {
    document.body.innerHTML = html;
    const scanner = new FieldScanner(document, { checkLayout: false });
    const scanned = scanner.scan();
    const fields = scanned.map((field) => ({ key: fieldKey(0, field.id), frameId: 0, field }));
    const s = settingsWith(own);
    const choices = resolveChoices(fields, undefined, s.customFields);
    const plan = planFill({
      fields,
      keys: new Set(fields.map((f) => f.key)),
      typeOf: (f) => effectiveType(f, choices),
      customFor: (t) => customValuesFor(t, s, 'settings', null, 1),
      explicit: true,
      identity,
      opts,
      seed: 1,
      requestId: 'r',
    });
    const results = new FillEngine(scanner).fill(plan.get(0)!);
    void extra;
    return { results, fields };
  }

  it('fills a matching text field with your value, and leaves unrelated fields on dummy data', () => {
    const { results } = run(
      `<label for="e">Employee number</label><input id="e" />
       <label for="f">First name</label><input id="f" name="first_name" />`,
      [emp],
    );
    expect(results.every((r) => r.status === 'filled')).toBe(true);
    expect((document.getElementById('e') as HTMLInputElement).value).toBe('E-1001');
    expect((document.getElementById('f') as HTMLInputElement).value).not.toBe('');
  });

  it('picks the matching option of a dropdown, and skips with a reason when none matches', () => {
    const own: CustomField = {
      id: 'dept',
      name: 'Department',
      keywords: ['department'],
      values: ['Finance'],
      mode: 'mine',
    };
    const html = (opts: string) =>
      `<label for="d">Department</label><select id="d"><option value="">Select</option>${opts}</select>`;
    const hit = run(html('<option>Sales</option><option>Finance</option>'), [own]);
    expect(hit.results[0]).toMatchObject({ status: 'filled' });
    expect((document.getElementById('d') as HTMLSelectElement).value).toBe('Finance');
    const miss = run(html('<option>Sales</option>'), [own]);
    expect(miss.results[0]).toMatchObject({ status: 'skipped', reason: expect.stringContaining('saved values') });
  });

  it('skips a matching field that has no values yet', () => {
    const { results } = run(`<label for="e">Employee number</label><input id="e" />`, [{ ...emp, values: [] }]);
    expect(results[0]).toMatchObject({ status: 'skipped', reason: expect.stringContaining('no saved values') });
    expect((document.getElementById('e') as HTMLInputElement).value).toBe('');
  });
});

describe('import and export', () => {
  const base = (): Settings => settingsWith([emp, policy]);
  const sites = { 'a.example.com': { 'text|n:x': 'custom:emp1' as const } };

  it('round-trips your fields and the choices that point at them', () => {
    const file = buildExport(base(), sites, new Date(NOW));
    const r = parseImport(serializeExport(file), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.settings.customFields).toEqual(base().customFields);
    expect(r.data.sites).toEqual(sites);
    expect(r.data.summary.customFields).toBe(2);
  });

  it('explains what is wrong with a bad field', () => {
    const file = JSON.parse(serializeExport(buildExport(base(), {}, new Date(NOW)))) as {
      settings: { customFields: unknown[] };
    };
    const bad = (mutate: (list: Record<string, unknown>[]) => void): string[] => {
      const copy = JSON.parse(JSON.stringify(file)) as typeof file;
      mutate(copy.settings.customFields as Record<string, unknown>[]);
      const r = parseImport(JSON.stringify(copy), NOW);
      if (r.ok) throw new Error('expected failure');
      return r.errors;
    };
    expect(bad((l) => void (l[0]!.id = 'no good'))[0]).toContain('settings.customFields[0].id');
    expect(bad((l) => void (l[1]!.name = 'employee id'))[0]).toContain('used by another field');
    expect(bad((l) => void (l[0]!.keywords = ['x']))[0]).toContain('keywords[0]');
    expect(bad((l) => void (l[0]!.values = [''])).join()).toContain('values[0]');
    expect(bad((l) => void (l[0]!.mode = 'dummy'))[0]).toContain('mode');
    expect(
      bad(
        (l) =>
          void (l[0]!.values = Array(51)
            .fill('v')
            .map((v, i) => `${v}${i}`)),
      ).join(),
    ).toContain('at most 50');
    const r = parseImport(
      JSON.stringify({ ...file, app: 'FillWink', schemaVersion: 1, sites: { 'a.com': { fp: 'custom:missing' } } }),
      NOW,
    );
    // A choice of a field that no longer exists is dropped, not a reason to refuse the file.
    expect(r.ok && r.data.warnings.join()).toContain('a field you have deleted');
  });

  it('replace swaps your fields for the file', () => {
    const r = parseImport(serializeExport(buildExport(base(), sites, new Date(NOW))), NOW);
    if (!r.ok) throw new Error('parse');
    const out = applyImport(
      settingsWith([{ ...emp, id: 'other', name: 'Other', keywords: [], values: ['z'] }]),
      {},
      r.data,
      'replace',
    );
    expect(out.settings.customFields.map((c) => c.name)).toEqual(['Employee ID', 'Policy number']);
    expect(out.sites).toEqual(sites);
  });

  it('merge adds new fields, joins same-named ones, and keeps remembered choices pointing at the right field', () => {
    const file = settingsWith([
      { id: 'zzz', name: 'employee id', keywords: ['badge'], values: ['E-9'], mode: 'randomMine' },
      { id: 'emp1', name: 'Badge colour', keywords: [], values: ['red'], mode: 'mine' }, // id clash, different field
    ]);
    const parsed = parseImport(
      serializeExport(buildExport(file, { 'b.example.com': { fp1: 'custom:zzz', fp2: 'custom:emp1' } }, new Date(NOW))),
      NOW,
    );
    if (!parsed.ok) throw new Error(parsed.errors.join());
    const out = applyImport(base(), {}, parsed.data, 'merge', () => 'abcdef123456');
    const byName = Object.fromEntries(out.settings.customFields.map((c) => [c.name, c]));
    expect(Object.keys(byName)).toEqual(['Employee ID', 'Policy number', 'Badge colour']);
    expect(byName['Employee ID']).toMatchObject({
      keywords: ['emp id', 'employee number', 'badge'],
      values: ['E-1001', 'E-1002', 'E-9'],
    });
    expect(byName['Badge colour']?.id).toBe('abcdef12'); // new id because "emp1" was taken
    expect(out.sites['b.example.com']).toEqual({ fp1: 'custom:emp1', fp2: 'custom:abcdef12' });
  });

  it('settings stored for remembered choices survive a round trip through the store', async () => {
    const kv = memoryKV();
    const store = new SitesStore(kv);
    await store.setChoice('A.example.com', 'fp', 'custom:emp1');
    expect(await store.load()).toEqual({ 'a.example.com': { fp: 'custom:emp1' } });
  });
});
