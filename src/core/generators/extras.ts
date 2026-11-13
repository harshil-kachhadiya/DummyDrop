import type { ExtraFieldType } from '../types';
import { ibanCheckDigits, isbn13CheckDigit, luhnCheckDigit } from './checksums';
import { LOCALES, type City, type LocaleId } from './locales';
import type { Rng } from './rng';

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MS_DAY = 86_400_000;

/** What the extra values are built from, so they agree with the rest of one identity. */
export interface ExtraBase {
  locale: LocaleId;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string;
  cityInfo: City;
  now: number;
}

/** Two-letter state codes used by Indian vehicle numbers, driving licences and company IDs. */
const STATE_CODES = ['MH', 'DL', 'KA', 'TN', 'GJ', 'UP', 'RJ', 'WB', 'AP', 'TS', 'KL', 'PB', 'HR', 'MP'];
const STATE_OF: Record<string, string> = {
  Maharashtra: 'MH',
  Delhi: 'DL',
  Karnataka: 'KA',
  'Tamil Nadu': 'TN',
  Gujarat: 'GJ',
  'Uttar Pradesh': 'UP',
  Rajasthan: 'RJ',
  'West Bengal': 'WB',
  Telangana: 'TS',
  Kerala: 'KL',
  Punjab: 'PB',
  Haryana: 'HR',
  'Madhya Pradesh': 'MP',
};
const STD_OF: Record<string, string> = {
  Mumbai: '22',
  Pune: '20',
  Delhi: '11',
  'New Delhi': '11',
  Bengaluru: '80',
  Bangalore: '80',
  Chennai: '44',
  Kolkata: '33',
  Hyderabad: '40',
  Ahmedabad: '79',
  Jaipur: '141',
  Lucknow: '522',
};
const COORDS: Record<string, [number, number]> = {
  Mumbai: [19.07609, 72.877426],
  Pune: [18.52043, 73.856743],
  Delhi: [28.613939, 77.209021],
  'New Delhi': [28.613939, 77.209021],
  Bengaluru: [12.971599, 77.594566],
  Bangalore: [12.971599, 77.594566],
  Chennai: [13.08268, 80.270721],
  Kolkata: [22.572645, 88.363892],
  Hyderabad: [17.385044, 78.486671],
  Ahmedabad: [23.022505, 72.571365],
  Jaipur: [26.912434, 75.78727],
  Lucknow: [26.846695, 80.946167],
};

const UPI_HANDLES = ['okhdfcbank', 'oksbi', 'okicici', 'okaxis', 'ybl', 'paytm', 'ibl'];
const NICKNAMES = ['Champ', 'Buddy', 'Sunny', 'Raja', 'Pinky', 'Tiger', 'Chotu', 'Bunty', 'Gudiya', 'Rocky'];
const MARITAL = ['Single', 'Married'];
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const NATIONALITY: Record<LocaleId, string> = {
  IN: 'Indian',
  US: 'American',
  GB: 'British',
  CA: 'Canadian',
  AU: 'Australian',
};
const LANDMARKS = [
  'Near City Mall',
  'Opposite Metro Station',
  'Behind Central Park',
  'Next to the Post Office',
  'Near Railway Station',
  'Beside the Bus Depot',
  'Opposite Government Hospital',
];
const LOCALITIES = [
  'Andheri West',
  'Koramangala',
  'Salt Lake',
  'Banjara Hills',
  'Connaught Place',
  'Anna Nagar',
  'Vastrapur',
  'Kothrud',
  'Indiranagar',
  'Powai',
];
const DEPARTMENTS = [
  'Engineering',
  'Sales',
  'Marketing',
  'Human Resources',
  'Finance',
  'Operations',
  'Customer Support',
  'Legal',
  'IT',
  'Procurement',
];
const QUALIFICATIONS = ['B.Tech', 'M.Tech', 'MBA', 'B.Com', 'M.Sc', 'BCA', 'MCA', 'B.A.', 'B.Sc', 'Ph.D'];
const COLLEGE_PREFIX = ['Greenfield', 'Sunrise', 'Riverside', 'Lakeview', 'Hillcrest', 'Maple Grove', 'Northgate'];
const COLLEGE_KIND = [
  'Institute of Technology',
  'College of Commerce',
  'University',
  'College of Engineering',
  'Institute of Management',
];
const BRANCH_CODES = ['CS', 'EC', 'ME', 'CE', 'IT', 'EE'];
const SKILLS = [
  'JavaScript',
  'SQL',
  'Communication',
  'Python',
  'Excel',
  'Project management',
  'React',
  'Testing',
  'Customer service',
  'Data analysis',
];
const BANKS = [
  'State Bank of India',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Punjab National Bank',
  'Kotak Mahindra Bank',
  'Bank of Baroda',
  'Canara Bank',
];
const SECURITY_ANSWERS = ['Sunrise', 'Buddy', 'Green', 'Blue Door', 'Maple Street', 'Tiger', 'Silver'];
const SUBJECTS = [
  'Question about my order',
  'Request for a callback',
  'Feedback on the service',
  'Trouble signing in',
  'Query about an invoice',
  'Product information request',
];

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const letters = (rng: Rng, n: number): string => rng.chars(n, UPPER);

/** A version-4 UUID drawn from the generator, so the same seed gives the same one. */
function uuid(rng: Rng): string {
  const hex = (n: number): string => rng.chars(n, '0123456789abcdef');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${rng.chars(1, '89ab')}${hex(3)}-${hex(12)}`;
}

/** A 15-digit IMEI: an 8-digit type code, 6 digits of serial and a Luhn check digit. */
function imei(rng: Rng): string {
  const body = `${rng.pick(['35', '86', '99'])}${rng.digits(12)}`;
  return body + luhnCheckDigit(body);
}

/** A card-style IBAN (Germany, or the UK for a UK address) with correct check digits. */
function iban(rng: Rng, locale: LocaleId): string {
  const country = locale === 'GB' ? 'GB' : 'DE';
  const bban = country === 'GB' ? `${letters(rng, 4)}${rng.digits(14)}` : rng.digits(18);
  const raw = `${country}${ibanCheckDigits(country, bban)}${bban}`;
  return raw.replace(/(.{4})/g, '$1 ').trim();
}

function swift(rng: Rng, locale: LocaleId): string {
  const country =
    locale === 'IN' ? 'IN' : locale === 'GB' ? 'GB' : locale === 'US' ? 'US' : locale === 'CA' ? 'CA' : 'AU';
  return `${letters(rng, 4)}${country}${rng.chars(2, UPPER + '0123456789')}`;
}

function isbn(rng: Rng): string {
  const first12 = `978${rng.digits(9)}`;
  const d = first12 + isbn13CheckDigit(first12);
  return `${d.slice(0, 3)}-${d.slice(3, 4)}-${d.slice(4, 7)}-${d.slice(7, 12)}-${d.slice(12)}`;
}

function coordinates(rng: Rng, city: string): [number, number] {
  const known = COORDS[city];
  if (known) {
    // A point a few kilometres from the city centre.
    return [known[0] + rng.int(-300, 300) / 10_000, known[1] + rng.int(-300, 300) / 10_000];
  }
  return [rng.int(8_000_000, 35_000_000) / 1e6, rng.int(68_000_000, 97_000_000) / 1e6];
}

/**
 * The values for every extra field type, drawn from their own generator so adding them never changes
 * anything else in an identity. All of them are made up; those with a check digit pass it.
 */
export function generateExtraValues(rng: Rng, b: ExtraBase): Record<ExtraFieldType, string> {
  const locale = LOCALES[b.locale];
  const stateCode = STATE_OF[b.cityInfo.state] ?? rng.pick(STATE_CODES);
  const std = STD_OF[b.cityInfo.city] ?? rng.pick(['22', '11', '80', '44', '33', '40']);
  const first = b.firstName.toLowerCase().replace(/[^a-z]/g, '');
  const last = b.lastName.toLowerCase().replace(/[^a-z]/g, '');
  const nameOf = (): string => rng.pick(locale.firstNames);
  const gender = rng.pick(['Male', 'Female']);
  const [lat, lon] = coordinates(rng, b.cityInfo.city);
  const year = new Date(b.now).getUTCFullYear();
  const day = (offset: number): string => isoDay(b.now + offset * MS_DAY);

  const dlYear = rng.int(2005, year - 1);
  const dl = `${stateCode}${String(rng.int(1, 99)).padStart(2, '0')} ${dlYear}${rng.digits(7)}`;
  const abha = `${rng.pick(['91', '92'])}-${rng.digits(4)}-${rng.digits(4)}-${rng.digits(4)}`;
  const firstTwo = (b.firstName.slice(0, 4) || 'USER').toUpperCase();
  const [latitude, longitude] = [lat.toFixed(6), lon.toFixed(6)];

  return {
    drivingLicence: dl,
    voterId: `${letters(rng, 3)}${rng.digits(7)}`,
    passport: `${rng.chars(1, 'ABCDEFGHJKLMNPRSTUVWY')}${rng.digits(7, true)}`,
    tan: `${letters(rng, 4)}${rng.digits(5)}${letters(rng, 1)}`,
    cin: `U${rng.digits(5)}${stateCode}${rng.int(1995, year - 1)}PTC${rng.digits(6)}`,
    udyam: `UDYAM-${stateCode}-${String(rng.int(1, 40)).padStart(2, '0')}-${rng.digits(7)}`,
    upi: `${first}.${last}${rng.int(10, 99)}@${rng.pick(UPI_HANDLES)}`,
    micr: rng.digits(9, true),
    vehicleReg: `${stateCode}${String(rng.int(1, 60)).padStart(2, '0')}${letters(rng, 2)}${rng.digits(4, true)}`,
    uan: `10${rng.digits(10)}`,
    esic: rng.digits(17, true),
    landline: `0${std}-${rng.digits(10 - std.length, true)}`,
    din: `0${rng.digits(7)}`,
    abha,
    pnr: rng.digits(10, true),

    middleName: nameOf(),
    salutation: gender === 'Male' ? 'Mr' : 'Ms',
    gender,
    nickname: rng.pick(NICKNAMES),
    maritalStatus: rng.pick(MARITAL),
    fatherName: `${nameOf()} ${b.lastName}`,
    motherName: `${nameOf()} ${b.lastName}`,
    nationality: NATIONALITY[b.locale],
    bloodGroup: rng.pick(BLOOD),

    altEmail: `${first}${last}${rng.int(100, 999)}@example.com`,
    altPhone: locale.phone(rng),
    whatsapp: b.phone,
    linkedin: `https://www.linkedin.com/in/${first}-${last}-${rng.int(100, 999)}`,
    twitter: `@${first}_${last}${rng.int(10, 99)}`.slice(0, 15),
    telegram: `@${first}${last}_${rng.int(10, 99)}`,

    landmark: rng.pick(LANDMARKS),
    district: b.cityInfo.city,
    latitude,
    longitude,
    flatNo: `${rng.pick(['A', 'B', 'C', 'D', 'E'])}-${rng.int(1, 14)}${String(rng.int(1, 8)).padStart(2, '0')}`,
    locality: rng.pick(LOCALITIES),

    department: rng.pick(DEPARTMENTS),
    employeeId: `EMP${rng.digits(5, true)}`,
    salary: String(rng.int(300, 2400) * 1000),
    experience: String(rng.int(1, 15)),
    qualification: rng.pick(QUALIFICATIONS),
    college: `${rng.pick(COLLEGE_PREFIX)} ${rng.pick(COLLEGE_KIND)}`,
    gradYear: String(year - rng.int(1, 12)),
    rollNumber: `${String(rng.int(15, 25))}${rng.pick(BRANCH_CODES)}${rng.digits(3, true)}`,
    marks: String(rng.int(60, 95)),
    skills: rng
      .shuffle([...SKILLS])
      .slice(0, 3)
      .join(', '),

    cardholder: b.fullName,
    bankName: rng.pick(BANKS),
    branchName: `${b.cityInfo.city} Main Branch`,
    iban: iban(rng, b.locale),
    swift: swift(rng, b.locale),
    invoiceNo: `INV-${year}-${rng.digits(5, true)}`,
    utr: rng.digits(12, true),

    pin: rng.digits(4, true),
    securityAnswer: rng.pick(SECURITY_ANSWERS),
    referralCode: `${firstTwo}${rng.digits(4)}`,

    futureDate: day(rng.int(7, 90)),
    pastDate: day(-rng.int(30, 365)),
    appointmentDate: day(rng.int(2, 30)),

    quantity: String(rng.int(1, 5)),
    rating: String(rng.int(3, 5)),
    percentage: String(rng.int(10, 90)),
    subject: rng.pick(SUBJECTS),
    uuid: uuid(rng),
    ip: `192.168.${rng.int(0, 255)}.${rng.int(1, 254)}`,
    mac: [0x02, ...Array.from({ length: 5 }, () => rng.int(0, 255))]
      .map((n) => n.toString(16).padStart(2, '0').toUpperCase())
      .join(':'),
    imei: imei(rng),
    // 900-999 is an area number the SSA never issues, so this can never be a real person's number.
    ssn: `9${rng.digits(2)}-${String(rng.int(1, 99)).padStart(2, '0')}-${String(rng.int(1, 9999)).padStart(4, '0')}`,
    isbn: isbn(rng),
  };
}

/** Other ways a field may want the same value written, tried when the first form does not fit. */
export const EXTRA_VARIANTS: Partial<Record<ExtraFieldType, (value: string) => string[]>> = {
  drivingLicence: (v) => [v.replace(/ /g, ''), v.replace(/ /g, '-')],
  vehicleReg: (v) => [
    v.replace(/^(..)(..)(..)(....)$/, '$1 $2 $3 $4'),
    v.replace(/^(..)(..)(..)(....)$/, '$1-$2-$3-$4'),
  ],
  abha: (v) => [v.replace(/-/g, '')],
  landline: (v) => [v.replace('-', ''), `+91 ${v.slice(1).replace('-', ' ')}`, v.replace(/^0/, '')],
  upi: (v) => [v.toLowerCase()],
  iban: (v) => [v.replace(/ /g, '')],
  ssn: (v) => [v.replace(/-/g, '')],
  isbn: (v) => [v.replace(/-/g, '')],
  mac: (v) => [v.replace(/:/g, '-'), v.replace(/:/g, '').toLowerCase()],
  pin: (v) => [`${v}${v.slice(0, 2)}`],
  twitter: (v) => [v.replace(/^@/, '')],
  telegram: (v) => [v.replace(/^@/, '')],
  referralCode: (v) => [v.toLowerCase()],
};
