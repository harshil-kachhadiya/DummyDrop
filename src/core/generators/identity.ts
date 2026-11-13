import type { CoreFieldType, FieldType } from '../types';
import { gstinCheckChar, verhoeffCheckDigit } from './checksums';
import { aliasAddress } from './alias';
import { localIsoDate, localTime } from './dates';
import { BANK_CODES, COMPANY_WORDS, JOB_TITLES, LOCALES, LOREM_WORDS, type City, type LocaleId } from './locales';
import { generateExtraValues } from './extras';
import { Rng } from './rng';

export type GeneratedType = Exclude<FieldType, 'unknown'>;

export interface PasswordRules {
  length: number;
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
}

export interface GeneratorOptions {
  locale: LocaleId;
  emailDomains: string[];
  password: PasswordRules;
  /** The user's own address: generated emails become you+name123@domain, so a real inbox gets the mail. */
  emailAlias?: string;
  /** Reference "now" in ms. Injected so tests are reproducible. */
  now: number;
  /** A field whose type couldn't be detected gets a plausible random value instead of being skipped. */
  fillUnknown: boolean;
}

export const DEFAULT_PASSWORD_RULES: PasswordRules = {
  length: 14,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
};

export const SAFE_EMAIL_DOMAINS = ['example.com', 'example.org', 'test.com'];
export const COMMON_EMAIL_DOMAINS = ['gmail.com', 'outlook.com'];

export const DEFAULT_GENERATOR_OPTIONS: GeneratorOptions = {
  locale: 'IN',
  emailDomains: SAFE_EMAIL_DOMAINS,
  password: DEFAULT_PASSWORD_RULES,
  now: Date.now(),
  fillUnknown: true,
};

/** Well-known processor test cards (Luhn valid). 16 digits, 3-digit CVV, so they fit common field limits. */
export const TEST_CARDS = [
  { brand: 'visa', number: '4111111111111111', cvvLength: 3 },
  { brand: 'visa', number: '4242424242424242', cvvLength: 3 },
  { brand: 'mastercard', number: '5555555555554444', cvvLength: 3 },
  { brand: 'mastercard', number: '5105105105105100', cvvLength: 3 },
  { brand: 'discover', number: '6011111111111117', cvvLength: 3 },
] as const;

export interface Identity {
  /** One ready-to-use string per field type, all from the same person. */
  values: Record<GeneratedType, string>;
  locale: LocaleId;
  age: number;
  dobISO: string;
  expiry: { month: number; year: number };
  cardBrand: string;
  /** Postal code is also kept raw for formatting variants. */
  cityInfo: City;
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
export const PASSWORD_SYMBOLS = '!@#$%^&*-_+=?';

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Whole years between a birth date and `now`. */
export function ageFromDob(dobISO: string, now: number): number {
  const dob = new Date(`${dobISO}T00:00:00Z`);
  const ref = new Date(now);
  let age = ref.getUTCFullYear() - dob.getUTCFullYear();
  const m = ref.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && ref.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

/** Password honoring the rules; every enabled class appears at least once. */
export function generatePassword(rng: Rng, rules: PasswordRules, length = rules.length): string {
  const pools: string[] = [];
  if (rules.upper) pools.push(UPPER);
  if (rules.lower) pools.push(LOWER);
  if (rules.digits) pools.push(DIGITS);
  if (rules.symbols) pools.push(PASSWORD_SYMBOLS);
  if (pools.length === 0) pools.push(LOWER, DIGITS);
  const len = Math.max(length, pools.length);
  const chars = pools.map((p) => rng.chars(1, p));
  const all = pools.join('');
  while (chars.length < len) chars.push(rng.chars(1, all));
  return rng.shuffle(chars).join('');
}

export function generateUsername(rng: Rng, first: string, last: string): string {
  const f = slug(first);
  const l = slug(last);
  const base = rng.pick([`${f}${l}`, `${f}.${l}`, `${f}_${l}`, `${f.charAt(0)}${l}`, `${f}${l.charAt(0)}`]);
  const suffix = rng.digits(rng.int(2, 3));
  const trimmed = base.slice(0, 20 - suffix.length).replace(/[._]+$/, '');
  let name = `${trimmed}${suffix}`;
  while (name.length < 5) name += rng.digits(1);
  return name;
}

export function generateEmail(rng: Rng, first: string, last: string, domains: string[]): string {
  const f = slug(first);
  const l = slug(last);
  const local = rng.pick([
    `${f}.${l}`,
    `${f}${l}`,
    `${f}.${l}${rng.int(1, 99)}`,
    `${f}${l.charAt(0)}${rng.int(10, 99)}`,
  ]);
  const domain = domains.length > 0 ? rng.pick(domains) : 'example.com';
  return `${local}@${domain}`;
}

/** One lowercase placeholder word, for a field whose type couldn't be detected. */
export function generateWord(rng: Rng): string {
  return rng.pick(LOREM_WORDS);
}

/** A short, readable placeholder phrase of about `targetLength` characters, for an undetected field. */
export function generateShortText(rng: Rng, targetLength: number): string {
  const words: string[] = [];
  let total = 0;
  while (total < targetLength || words.length === 0) {
    const w = rng.pick(LOREM_WORDS);
    words.push(w);
    total += w.length + 1;
  }
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function generateLorem(rng: Rng, targetLength: number): string {
  const sentences: string[] = [];
  let total = 0;
  while (total - 1 < targetLength) {
    const words: string[] = [];
    const n = rng.int(6, 12);
    for (let i = 0; i < n; i++) words.push(rng.pick(LOREM_WORDS));
    const first = words[0] as string;
    words[0] = first.charAt(0).toUpperCase() + first.slice(1);
    const sentence = `${words.join(' ')}.`;
    sentences.push(sentence);
    total += sentence.length + 1;
  }
  return sentences.join(' ');
}

function randomPan(rng: Rng, lastName: string): string {
  const surnameInitial = lastName.charAt(0).toUpperCase();
  return `${rng.chars(3, UPPER)}P${surnameInitial}${rng.digits(4, true)}${rng.chars(1, UPPER)}`;
}

/** A time between 08:00 and 20:00, on a five-minute mark. */
function randomTimeOfDay(rng: Rng): string {
  const mins = rng.int(96, 240) * 5;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

/** Builds one internally consistent fake person for a single fill. */
export function generateIdentity(rng: Rng, opts: GeneratorOptions): Identity {
  const locale = LOCALES[opts.locale];
  const firstName = rng.pick(locale.firstNames);
  const lastName = rng.pick(locale.lastNames);
  const fullName = `${firstName} ${lastName}`;
  const cityInfo = rng.pick(locale.cities);

  const age = rng.int(21, 55);
  const dob = new Date(opts.now);
  dob.setUTCFullYear(dob.getUTCFullYear() - age);
  dob.setUTCDate(dob.getUTCDate() - rng.int(0, 364));
  const dobISO = isoDate(dob);

  const card = rng.pick(TEST_CARDS);
  const nowDate = new Date(opts.now);
  const expiry = {
    month: rng.int(1, 12),
    year: nowDate.getUTCFullYear() + rng.int(2, 6),
  };

  const pan = randomPan(rng, lastName);
  const gstState = cityInfo.gst ?? rng.pick(LOCALES.IN.cities).gst ?? '27';
  const gstBase = `${gstState}${pan}${rng.chars(1, '123456789')}Z`;
  const gstin = gstBase + gstinCheckChar(gstBase);

  const aadhaarBase = rng.chars(1, '23456789') + rng.digits(10);
  const aadhaar = aadhaarBase + verhoeffCheckDigit(aadhaarBase);

  const company = `${rng.pick(COMPANY_WORDS)} ${rng.pick(locale.companySuffixes)}`;
  const streetNo = rng.int(1, 240);
  const address1 =
    opts.locale === 'IN' ? `${streetNo}, ${rng.pick(locale.streets)}` : `${streetNo} ${rng.pick(locale.streets)}`;

  const core: Record<Exclude<CoreFieldType, 'unknown'>, string> = {
    firstName,
    lastName,
    fullName,
    username: generateUsername(rng, firstName, lastName),
    email: generateEmail(rng, firstName, lastName, opts.emailDomains),
    password: generatePassword(rng, opts.password),
    phone: locale.phone(rng),
    pincode: locale.postalCode(rng, cityInfo),
    address1,
    address2: rng.pick(locale.address2),
    city: cityInfo.city,
    state: cityInfo.state,
    country: locale.country,
    company,
    jobTitle: rng.pick(JOB_TITLES),
    dob: dobISO,
    age: String(age),
    website: `https://www.${slug(firstName)}${slug(lastName)}.example.com`,
    cardNumber: card.number,
    cardExpiry: `${String(expiry.month).padStart(2, '0')}/${String(expiry.year % 100).padStart(2, '0')}`,
    cvv: rng.digits(card.cvvLength),
    otp: rng.digits(6, true),
    aadhaar,
    pan,
    gstin,
    ifsc: `${rng.pick(BANK_CODES)}0${rng.chars(6, UPPER + DIGITS)}`,
    bankAccount: rng.digits(rng.int(11, 16), true),
    longText: generateLorem(rng, 220),
    currentDate: localIsoDate(opts.now),
    currentTime: localTime(opts.now),
    randomTime: randomTimeOfDay(rng),
  };
  // The extra field types get their own generator, seeded by one draw made here, so they never shift the values above
  // and turning the alias on does not change them either.
  const extraSeed = rng.int(0, 0x7fffffff);
  // Drawn after that, so turning the alias on does not change any other generated value.
  if (opts.emailAlias) {
    const alias = aliasAddress(opts.emailAlias, `${slug(firstName)}${rng.int(100, 999)}`);
    if (alias) core.email = alias;
  }
  const extras = generateExtraValues(new Rng(extraSeed), {
    locale: opts.locale,
    firstName,
    lastName,
    fullName,
    phone: core.phone,
    cityInfo,
    now: opts.now,
  });
  const values: Record<GeneratedType, string> = { ...core, ...extras };

  return {
    values,
    locale: opts.locale,
    age,
    dobISO,
    expiry,
    cardBrand: card.brand,
    cityInfo,
  };
}
