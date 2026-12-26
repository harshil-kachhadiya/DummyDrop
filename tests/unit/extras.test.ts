import { afterEach, describe, expect, it } from 'vitest';
import { EXTRA_FIELDS, GROUP_LABELS } from '../../src/core/extraFields';
import { FIELD_GROUPS, FIELD_LABELS, groupOf } from '../../src/core/fieldTypes';
import { FillEngine, type FillRequest } from '../../src/core/fill';
import {
  DEFAULT_PASSWORD_RULES,
  EXTRA_VARIANTS,
  generateIdentity,
  ibanCheckDigits,
  isIbanValid,
  isIsbn13Valid,
  isLuhnValid,
  produceValue,
  Rng,
  validateCustomValue,
  type GeneratorOptions,
  type LocaleId,
} from '../../src/core/generators';
import { FieldScanner } from '../../src/core/scanner';
import { EXTRA_FIELD_TYPES, FIELD_TYPES, type ExtraFieldType, type FieldType } from '../../src/core/types';
import { hi } from '../../src/i18n/hi';

const NOW = Date.UTC(2026, 10, 13);
const opts = (locale: LocaleId = 'IN'): GeneratorOptions => ({
  locale,
  emailDomains: ['example.com'],
  password: DEFAULT_PASSWORD_RULES,
  now: NOW,
  fillUnknown: true,
});
const vctx = { locale: 'IN' as LocaleId, password: DEFAULT_PASSWORD_RULES, now: NOW };

describe('the extra field types', () => {
  it('are registered once each, with a name, a group and an example', () => {
    expect(EXTRA_FIELD_TYPES.length).toBe(69);
    expect(new Set(FIELD_TYPES).size).toBe(FIELD_TYPES.length);
    for (const t of EXTRA_FIELD_TYPES) {
      const m = EXTRA_FIELDS[t];
      expect(m.label, t).toBeTruthy();
      expect(m.example, t).toBeTruthy();
      expect(m.rules.length, t).toBeGreaterThan(0);
      expect(FIELD_GROUPS, t).toContain(m.group);
      expect(FIELD_LABELS[t]).toBe(m.label);
      expect(groupOf(t)).toBe(m.group);
    }
    expect(Object.keys(EXTRA_FIELDS).sort()).toEqual([...EXTRA_FIELD_TYPES].sort());
  });

  it('keep their order, so the website lists them as the source does', () => {
    expect(Object.keys(EXTRA_FIELDS)).toEqual([...EXTRA_FIELD_TYPES]);
  });

  it('have an example that is itself a valid value', () => {
    for (const t of EXTRA_FIELD_TYPES) {
      const r = validateCustomValue(t, EXTRA_FIELDS[t].example, vctx);
      // the date types' examples are fixed dates, so only the shape matters for them
      if (t === 'futureDate' || t === 'pastDate' || t === 'appointmentDate') continue;
      expect(r.valid, `${t}: ${EXTRA_FIELDS[t].example}`).toBe(true);
    }
  });

  it('generate a valid value for every type, for every country, across many identities', () => {
    for (const locale of ['IN', 'US', 'GB', 'CA', 'AU'] as LocaleId[]) {
      for (let seed = 1; seed <= 60; seed++) {
        const id = generateIdentity(new Rng(seed), opts(locale));
        for (const t of EXTRA_FIELD_TYPES) {
          const v = id.values[t];
          expect(v, `${t} (${locale}, seed ${seed})`).toBeTruthy();
          const r = validateCustomValue(t, v, { ...vctx, locale });
          expect(r.valid, `${t}: ${v} (${locale}, seed ${seed}) ${r.valid ? '' : r.message}`).toBe(true);
        }
      }
    }
  });

  it('are the same for the same seed, and differ between seeds', () => {
    const a = generateIdentity(new Rng(5), opts());
    const b = generateIdentity(new Rng(5), opts());
    const c = generateIdentity(new Rng(6), opts());
    for (const t of EXTRA_FIELD_TYPES) expect(a.values[t]).toBe(b.values[t]);
    const same = EXTRA_FIELD_TYPES.filter((t) => a.values[t] === c.values[t]);
    expect(same.length).toBeLessThan(EXTRA_FIELD_TYPES.length / 2);
  });

  it('have real formats and working check digits', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const v = generateIdentity(new Rng(seed), opts()).values;
      expect(v.pan).toMatch(/^[A-Z]{5}\d{4}[A-Z]$/);
      expect(v.drivingLicence).toMatch(/^[A-Z]{2}\d{2} \d{11}$/);
      expect(v.vehicleReg).toMatch(/^[A-Z]{2}\d{2}[A-Z]{2}\d{4}$/);
      expect(v.cin).toHaveLength(21);
      expect(v.udyam).toMatch(/^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/);
      expect(v.landline.replace(/\D/g, '')).toHaveLength(11); // 0 + a 10-digit number including the STD code
      expect(isIbanValid(v.iban)).toBe(true);
      expect(isLuhnValid(v.imei)).toBe(true);
      expect(isIsbn13Valid(v.isbn)).toBe(true);
      // 900-999 is an area number the SSA never issues, so no generated SSN can be a real person's
      expect(Number(v.ssn.slice(0, 3))).toBeGreaterThanOrEqual(900);
      expect(v.mac).toMatch(/^02(:[0-9A-F]{2}){5}$/);
      expect(Number(v.latitude)).toBeGreaterThan(8);
      expect(Number(v.latitude)).toBeLessThan(36);
      expect(v.whatsapp).toBe(v.phone);
      expect(v.cardholder).toBe(v.fullName);
    }
    expect(ibanCheckDigits('GB', 'WEST12345698765432')).toBe('82'); // the standard example IBAN GB82 WEST 1234 5698 7654 32
    expect(isIbanValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(isIbanValid('GB83 WEST 1234 5698 7654 32')).toBe(false);
    expect(isIsbn13Valid('978-0-306-40615-7')).toBe(true);
    expect(isIsbn13Valid('978-0-306-40615-8')).toBe(false);
  });

  it('stay in step with the rest of the identity', () => {
    const id = generateIdentity(new Rng(9), opts());
    expect(id.values.district).toBe(id.values.city);
    expect(id.values.fatherName.endsWith(id.values.lastName)).toBe(true);
    expect(id.values.upi.startsWith(`${id.values.firstName.toLowerCase()}.`)).toBe(true);
    expect(id.values.nationality).toBe('Indian');
    expect(generateIdentity(new Rng(9), opts('GB')).values.nationality).toBe('British');
  });

  it('turning on the email alias changes nothing in them', () => {
    const plain = generateIdentity(new Rng(11), opts());
    const aliased = generateIdentity(new Rng(11), { ...opts(), emailAlias: 'me@gmail.com' });
    for (const t of EXTRA_FIELD_TYPES) expect(aliased.values[t], t).toBe(plain.values[t]);
  });

  it('are offered in other written forms when the first does not fit', () => {
    const v = generateIdentity(new Rng(3), opts()).values;
    const fit = (t: ExtraFieldType, constraints: { maxLength?: number; pattern?: string }) => {
      const r = produceValue(
        { type: t, inputType: 'text', constraints },
        { identity: generateIdentity(new Rng(3), opts()), rng: new Rng(1), opts: opts() },
      );
      return r.ok ? r.value : null;
    };
    expect(fit('drivingLicence', { maxLength: 15 })).toBe(v.drivingLicence.replace(' ', ''));
    expect(fit('abha', { maxLength: 14 })).toBe(v.abha.replace(/-/g, ''));
    expect(fit('iban', { maxLength: 22 })).toBe(v.iban.replace(/ /g, ''));
    expect(fit('ssn', { pattern: '\\d{9}' })).toBe(v.ssn.replace(/-/g, ''));
    expect(fit('mac', { maxLength: 17, pattern: '([0-9A-F]{2}-){5}[0-9A-F]{2}' })).toBe(v.mac.replace(/:/g, '-'));
    expect(EXTRA_VARIANTS.pin?.('4821')).toEqual(['482148']);
  });

  it('are valid dates for a date picker, inside its limits', () => {
    const id = generateIdentity(new Rng(2), opts());
    const ctx = { identity: id, rng: new Rng(4), opts: opts() };
    const get = (t: FieldType, c: { min?: string; max?: string } = {}) => {
      const r = produceValue({ type: t, inputType: 'date', constraints: c }, ctx);
      return r.ok ? r.value : null;
    };
    const today = '2026-11-13';
    expect(get('futureDate')! > today).toBe(true);
    expect(get('pastDate')! < today).toBe(true);
    expect(get('appointmentDate')! > today).toBe(true);
    expect(get('futureDate', { min: '2027-01-01', max: '2027-01-10' })).toMatch(/^2027-01-/);
    expect(get('pastDate', { min: '2020-05-01', max: '2020-05-03' })).toMatch(/^2020-05-0[123]$/);
    // a time picker can't hold a date
    expect(produceValue({ type: 'futureDate', inputType: 'time', constraints: {} }, ctx).ok).toBe(false);
  });

  it('fit a number box, whatever its step', () => {
    const id = generateIdentity(new Rng(2), opts());
    const ctx = { identity: id, rng: new Rng(4), opts: opts() };
    const num = (t: FieldType, c: { min?: string; max?: string; step?: string }) =>
      produceValue({ type: t, inputType: 'number', constraints: c }, ctx);
    expect(num('quantity', { min: '1', max: '10' })).toMatchObject({ ok: true });
    expect(num('rating', { min: '1', max: '5' })).toMatchObject({ ok: true });
    expect(num('salary', {})).toMatchObject({ ok: true });
    const whole = num('latitude', {});
    expect(whole.ok && /^-?\d+$/.test(whole.value)).toBe(true); // no fine step: a whole degree
    const fine = num('latitude', { step: '0.000001' });
    expect(fine.ok && /^-?\d+\.\d{6}$/.test(fine.value)).toBe(true);
    const any = num('longitude', { step: 'any' });
    expect(any.ok && Number(any.value) > 60).toBe(true);
    // A field that only takes large orders gets one, rather than being skipped.
    const many = num('quantity', { min: '100', max: '200' });
    expect(many.ok && Number(many.value) >= 100 && Number(many.value) <= 200).toBe(true);
  });
});

describe('saved values for the extra types', () => {
  it('reject values that break the shape, with a hint', () => {
    expect(validateCustomValue('voterId', 'abc', vctx)).toEqual({
      valid: false,
      message: 'Use a value in this format: ABC1234567.',
    });
    expect(validateCustomValue('voterId', 'XYZ1234567', vctx).valid).toBe(true);
    expect(validateCustomValue('iban', 'DE00 3704 0044 0532 0130 00', vctx).valid).toBe(false);
    expect(validateCustomValue('imei', '356938035643808', vctx).valid).toBe(false);
    expect(validateCustomValue('isbn', '978-0-306-40615-8', vctx).valid).toBe(false);
    expect(validateCustomValue('pastDate', '2999-01-01', vctx).valid).toBe(false);
    expect(validateCustomValue('futureDate', '2000-01-01', vctx).valid).toBe(false);
    expect(validateCustomValue('futureDate', '2030-05-01', vctx).valid).toBe(true);
    expect(validateCustomValue('bloodGroup', 'AB-', vctx).valid).toBe(true);
    expect(validateCustomValue('bloodGroup', 'C+', vctx).valid).toBe(false);
    expect(validateCustomValue('department', 'Engineering', vctx).valid).toBe(true);
    expect(validateCustomValue('department', 'x'.repeat(200), vctx).valid).toBe(false);
  });
});

describe('Hindi for the extra types', () => {
  it('names every type and every group', () => {
    for (const t of EXTRA_FIELD_TYPES) expect(hi[EXTRA_FIELDS[t].label], t).toBeTruthy();
    for (const g of FIELD_GROUPS) expect(hi[GROUP_LABELS[g]], g).toBeTruthy();
  });
});

describe('filling a form with them', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('fills a form of fields by what they are, honouring limits, and the values validate', () => {
    document.body.innerHTML = `
      <form>
        <label for="a">Driving Licence No.</label><input id="a" name="dl" maxlength="15">
        <label for="b">Vehicle Registration Number</label><input id="b" name="veh">
        <label for="c">Date of Joining</label><input id="c" name="doj" type="date">
        <label for="d">Quantity</label><input id="d" name="qty" type="number" min="1" max="9">
        <label for="e">Blood Group</label><select id="e" name="bg"><option value="">Select</option><option>A+</option><option>B+</option><option>O+</option></select>
        <label for="f">IBAN</label><input id="f" name="iban" maxlength="22">
        <label for="g">Latitude</label><input id="g" name="lat" type="number" step="any">
      </form>`;
    const scanner = new FieldScanner(document, { checkLayout: false });
    const engine = new FillEngine(scanner);
    const fields = scanner.scan();
    const identity = generateIdentity(new Rng(8), opts());
    const types: Record<string, FieldType> = {
      dl: 'drivingLicence',
      veh: 'vehicleReg',
      doj: 'futureDate',
      qty: 'quantity',
      bg: 'bloodGroup',
      iban: 'iban',
      lat: 'latitude',
    };
    expect(Object.fromEntries(fields.map((f) => [f.name, f.detection.type]))).toEqual(types);
    const req: FillRequest = {
      requestId: 'r',
      seed: 3,
      identity,
      opts: opts(),
      items: fields.map((f) => ({ id: f.id, type: types[f.name as string] as FieldType, explicit: true })),
    };
    const results = engine.fill(req);
    expect(results.map((r) => r.status)).toEqual(Array(7).fill('filled'));
    const val = (n: string): string => (document.querySelector(`[name=${n}]`) as HTMLInputElement).value;
    expect(val('dl')).toMatch(/^[A-Z]{2}\d{13}$/); // the space had to go to fit 15 characters
    expect(val('veh')).toMatch(/^[A-Z]{2}\d{2}[A-Z]{2}\d{4}$/);
    expect(val('doj') > '2026-11-13').toBe(true);
    expect(Number(val('qty'))).toBeGreaterThanOrEqual(1);
    expect(['A+', 'B+', 'O+']).toContain(val('bg'));
    expect(val('iban')).toHaveLength(22);
    expect(isIbanValid(val('iban'))).toBe(true);
    expect(val('lat')).toMatch(/^\d+\.\d{6}$/);
  });
});
