import { FIELD_LABELS } from '../fieldTypes';
import { EXTRA_FIELDS } from '../extraFields';
import type { ExtraFieldType, FieldType } from '../types';
import { isGstinValid, isIbanValid, isIsbn13Valid, isLuhnValid, isVerhoeffValid } from './checksums';
import { defaultDateOrder, parseDateInput, parseTimeInput } from './dates';
import { ageFromDob, type PasswordRules } from './identity';
import type { LocaleId } from './locales';

export interface ValidationContext {
  locale: LocaleId;
  password: PasswordRules;
  now: number;
}

export type Validation = { valid: true } | { valid: false; message: string };

const ok: Validation = { valid: true };
const bad = (message: string): Validation => ({ valid: false, message });

// HTML living-standard email grammar, plus a no-edge/consecutive-dot rule.
const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function isValidEmail(s: string): boolean {
  const local = s.split('@')[0] ?? '';
  return EMAIL_RE.test(s) && !local.startsWith('.') && !local.endsWith('.') && !s.includes('..');
}

export const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_.]{4,19}$/;

const PHONE_RULES: Record<LocaleId, { re: RegExp; hint: string; dial: string }> = {
  IN: { re: /^[6-9]\d{9}$/, hint: '10 digits starting with 6, 7, 8 or 9', dial: '91' },
  US: { re: /^[2-9]\d{2}[2-9]\d{6}$/, hint: '10 digits, area code and exchange not starting with 0 or 1', dial: '1' },
  CA: { re: /^[2-9]\d{2}[2-9]\d{6}$/, hint: '10 digits, area code and exchange not starting with 0 or 1', dial: '1' },
  GB: { re: /^0\d{10}$/, hint: '11 digits starting with 0', dial: '44' },
  AU: { re: /^0\d{9}$/, hint: '10 digits starting with 0', dial: '61' },
};

export const POSTAL_RULES: Record<LocaleId, { re: RegExp; hint: string }> = {
  IN: { re: /^[1-9]\d{5}$/, hint: '6 digits, not starting with 0' },
  US: { re: /^\d{5}$/, hint: '5 digits' },
  CA: { re: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, hint: 'format A1A 1A1' },
  GB: { re: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i, hint: 'a UK postcode such as SW1A 1AA' },
  AU: { re: /^\d{4}$/, hint: '4 digits' },
};

/** National digits of a phone number: strips separators and a leading country code. */
export function nationalPhoneDigits(raw: string, locale: LocaleId): string {
  const rule = PHONE_RULES[locale];
  let d = raw.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) {
    d = d.slice(1);
    if (d.startsWith(rule.dial)) d = d.slice(rule.dial.length);
    if (locale === 'GB' || locale === 'AU') d = `0${d}`;
  }
  return d;
}

/** Kept for callers of the old name: a typed date to ISO (see parseDateInput). */
export const parseDobInput = parseDateInput;

/** How to type a date, in the order that matches the country setting. */
const dateHint = (locale: LocaleId): string =>
  defaultDateOrder(locale) === 'MDY'
    ? 'Use a real date such as 07/21/1994 (month first) or 1994-07-21.'
    : 'Use a real date such as 21/07/1994 (day first) or 1994-07-21.';

/** The extra field types: each has a fixed shape (see extraFields.ts), and a few also a check digit or a date rule. */
function validateExtra(type: ExtraFieldType, value: string, ctx: ValidationContext): Validation {
  const meta = EXTRA_FIELDS[type];
  const shape = bad(`Use a value in this format: ${meta.example}.`);
  switch (type) {
    case 'altEmail':
      return isValidEmail(value) ? ok : bad('Enter a valid email, like name@example.com.');
    case 'iban':
      return isIbanValid(value)
        ? ok
        : bad('This IBAN fails its check digits. Use one like DE89 3704 0044 0532 0130 00.');
    case 'imei':
      return /^\d{15}$/.test(value) && isLuhnValid(value) ? ok : bad('An IMEI has 15 digits and a valid check digit.');
    case 'isbn':
      return isIsbn13Valid(value) ? ok : bad('This ISBN fails its check digit.');
    case 'futureDate':
    case 'pastDate':
    case 'appointmentDate': {
      const iso = parseDateInput(value, ctx.locale);
      if (!iso) return bad(dateHint(ctx.locale));
      const today = new Date(ctx.now).toISOString().slice(0, 10);
      if (type === 'pastDate') return iso < today ? ok : bad('The date must be in the past.');
      return iso >= today ? ok : bad('The date must be today or in the future.');
    }
    default:
      if (meta.format) return meta.format.test(value) ? ok : shape;
      return value.length <= 120 ? ok : bad('Keep this under 120 characters.');
  }
}

const NAME_RE = /^[\p{L}][\p{L}\s'.-]*$/u;

/**
 * Validate a user-supplied custom value with the same rules the generators obey.
 * Messages explain how to fix the problem.
 */
export function validateCustomValue(type: FieldType, rawValue: string, ctx: ValidationContext): Validation {
  const value = rawValue.trim();
  const label = FIELD_LABELS[type];
  if (value === '') return bad(`Enter a ${label.toLowerCase()} value.`);

  switch (type) {
    case 'firstName':
    case 'lastName':
    case 'fullName':
      return NAME_RE.test(value) ? ok : bad('Use letters only (spaces, apostrophes and hyphens are fine).');
    case 'username':
      if (/^\d/.test(value)) return bad("A username can't start with a digit.");
      return USERNAME_RE.test(value)
        ? ok
        : bad('Use 5-20 letters, numbers, underscores or dots, starting with a letter.');
    case 'email':
      return isValidEmail(value) ? ok : bad('Enter a valid email, like name@example.com.');
    case 'password': {
      const r = ctx.password;
      if (value.length < Math.min(r.length, 12)) return bad(`Use at least ${Math.min(r.length, 12)} characters.`);
      if (r.upper && !/[A-Z]/.test(value)) return bad('Add an uppercase letter.');
      if (r.lower && !/[a-z]/.test(value)) return bad('Add a lowercase letter.');
      if (r.digits && !/\d/.test(value)) return bad('Add a digit.');
      if (r.symbols && !/[^A-Za-z0-9]/.test(value)) return bad('Add a symbol such as ! or #.');
      return ok;
    }
    case 'phone': {
      const rule = PHONE_RULES[ctx.locale];
      const digits = nationalPhoneDigits(value, ctx.locale);
      if (!/^\d+$/.test(digits)) return bad('A phone number can only contain digits.');
      return rule.re.test(digits) ? ok : bad(`Enter ${rule.hint}. You entered ${digits.length} digits.`);
    }
    case 'pincode': {
      const rule = POSTAL_RULES[ctx.locale];
      return rule.re.test(value) ? ok : bad(`Enter ${rule.hint}.`);
    }
    case 'address1':
    case 'address2':
    case 'city':
    case 'state':
    case 'country':
    case 'company':
    case 'jobTitle':
      return value.length <= 120 ? ok : bad('Keep this under 120 characters.');
    case 'dob': {
      const iso = parseDateInput(value, ctx.locale);
      if (!iso) return bad(dateHint(ctx.locale));
      const age = ageFromDob(iso, ctx.now);
      return age >= 0 && age <= 120 ? ok : bad('The date must be in the past, within the last 120 years.');
    }
    case 'currentTime':
    case 'randomTime':
      return parseTimeInput(value) ? ok : bad('Use a real time such as 14:30 or 2:30 PM.');
    case 'currentDate':
      return parseDateInput(value, ctx.locale) ? ok : bad(dateHint(ctx.locale));
    case 'age':
      return /^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 120
        ? ok
        : bad('Enter a whole number between 1 and 120.');
    case 'website': {
      try {
        const u = new URL(value);
        return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.')
          ? ok
          : bad('Enter a full web address starting with http:// or https://.');
      } catch {
        return bad('Enter a full web address, like https://example.com.');
      }
    }
    case 'cardNumber': {
      const digits = value.replace(/[\s-]/g, '');
      if (!/^\d{13,19}$/.test(digits)) return bad('Card numbers have 13-19 digits.');
      return isLuhnValid(digits)
        ? ok
        : bad('This number fails the card checksum. Use a test card like 4111 1111 1111 1111.');
    }
    case 'cardExpiry': {
      const m = /^(\d{2})\s*\/?\s*(\d{2}|\d{4})$/.exec(value);
      if (!m) return bad('Use MM/YY, like 08/29.');
      const month = Number(m[1]);
      const year = m[2]!.length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
      if (month < 1 || month > 12) return bad('The month must be between 01 and 12.');
      const now = new Date(ctx.now);
      const future = year > now.getUTCFullYear() || (year === now.getUTCFullYear() && month > now.getUTCMonth() + 1);
      return future ? ok : bad('The expiry date must be in the future.');
    }
    case 'cvv':
      return /^\d{3,4}$/.test(value) ? ok : bad('A CVV has 3 or 4 digits.');
    case 'otp':
      return /^\d{4,8}$/.test(value) ? ok : bad('An OTP has 4 to 8 digits.');
    case 'aadhaar': {
      const digits = value.replace(/[\s-]/g, '');
      if (!/^[2-9]\d{11}$/.test(digits)) return bad('Use 12 digits, starting with 2-9.');
      return isVerhoeffValid(digits) ? ok : bad('The last digit fails the Aadhaar checksum.');
    }
    case 'pan':
      return /^[A-Z]{5}\d{4}[A-Z]$/.test(value)
        ? ok
        : bad('Use 5 capital letters, 4 digits, then 1 capital letter (ABCDE1234F).');
    case 'gstin':
      return isGstinValid(value) ? ok : bad('Use a 15-character GSTIN with a correct checksum.');
    case 'ifsc':
      return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value)
        ? ok
        : bad('Use 4 capital letters, a 0, then 6 letters or digits (HDFC0001234).');
    case 'bankAccount':
      return /^\d{9,18}$/.test(value) ? ok : bad('Bank account numbers have 9 to 18 digits.');
    case 'longText':
      return value.length <= 5000 ? ok : bad('Keep this under 5,000 characters.');
    case 'unknown':
      return ok;
    default:
      return validateExtra(type, value, ctx);
  }
}
