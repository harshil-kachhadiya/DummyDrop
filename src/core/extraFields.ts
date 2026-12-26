import type { ExtraFieldType } from './types';

/** A keyword rule: a hit on normalised text (lowercase words) implies the type with strength `s`. */
export interface Pattern {
  re: RegExp;
  s: number;
  /** Ignore this hit when the same text also matches `unless`. */
  unless?: RegExp;
}

const p = (re: RegExp, s: number, unless?: RegExp): Pattern => ({ re, s, ...(unless ? { unless } : {}) });

/** How the field types are grouped in menus and settings. */
export const FIELD_GROUPS = [
  'person',
  'contact',
  'address',
  'work',
  'payment',
  'india',
  'account',
  'dates',
  'tech',
] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

export const GROUP_LABELS: Record<FieldGroup, string> = {
  person: 'Person',
  contact: 'Contact',
  address: 'Address',
  work: 'Work and education',
  payment: 'Payment and banking',
  india: 'Indian IDs',
  account: 'Account and security',
  dates: 'Dates and times',
  tech: 'Technical and other',
};

export interface ExtraMeta {
  label: string;
  group: FieldGroup;
  /** A realistic example, shown as a placeholder and used in messages. */
  example: string;
  rules: Pattern[];
  /** The shape a saved value must have. Types without one accept any short text. */
  format?: RegExp;
}

const NOT_URL = /\b(url|link|profile)\b/;
/** "Passport expiry", "Name as per passport": about the document, not its number. */
const NOT_THE_NUMBER =
  /\b(expiry|expiration|expires?|issue|issued|date|place|valid(ity)?|name|dob|birth|address|type|class|photo|copy|upload)\b/;

/**
 * Everything specific to the extra field types, in one place: its name, group, example, how it is recognised and
 * what a valid value looks like. (How it is generated lives in generators/extras.ts.)
 */
export const EXTRA_FIELDS: Record<ExtraFieldType, ExtraMeta> = {
  // ---- Indian IDs and finance
  drivingLicence: {
    label: 'Driving licence',
    group: 'india',
    example: 'MH14 20110012345',
    format: /^[A-Z]{2}\d{2}[ -]?\d{4}\d{7}$/i,
    rules: [
      p(
        /\b(driving ?licen[cs]e|driver ?s? ?licen[cs]e|dl ?(no|number|num|#)|licen[cs]e ?(no|number|num|#))\b/,
        0.96,
        NOT_THE_NUMBER,
      ),
      p(/\blicen[cs]e\b/, 0.55, NOT_THE_NUMBER),
    ],
  },
  voterId: {
    label: 'Voter ID (EPIC)',
    group: 'india',
    example: 'ABC1234567',
    format: /^[A-Z]{3}\d{7}$/,
    rules: [p(/\b(voter ?(id|card)?|epic ?(no|number)?|election (id|card)|electors? photo)\b/, 0.95, /\bname\b/)],
  },
  passport: {
    label: 'Passport number',
    group: 'india',
    example: 'A1234567',
    format: /^[A-Z]\d{7}$/,
    rules: [p(/\bpassport( ?(no|number|num|#|id))?\b/, 0.94, NOT_THE_NUMBER)],
  },
  tan: {
    label: 'TAN',
    group: 'india',
    example: 'ABCD12345E',
    format: /^[A-Z]{4}\d{5}[A-Z]$/,
    rules: [p(/\btan ?(no|number|num)?\b|\btax deduction account( number)?\b/, 0.93), p(/^tan$/, 0.7)],
  },
  cin: {
    label: 'CIN (company ID)',
    group: 'india',
    example: 'U12345MH2010PTC123456',
    format: /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/,
    rules: [p(/\bcin ?(no|number|num)?\b|\b(corporate|company) identification( number)?\b/, 0.95)],
  },
  udyam: {
    label: 'Udyam registration',
    group: 'india',
    example: 'UDYAM-MH-12-1234567',
    format: /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/,
    rules: [p(/\budyam\b|\bmsme ?(reg(istration)?)? ?(no|number)?\b|\budyog aadhaar\b/, 0.97)],
  },
  upi: {
    label: 'UPI ID',
    group: 'india',
    example: 'aarav.sharma@okhdfcbank',
    format: /^[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}$/,
    rules: [
      p(
        /\bupi ?(id|address|handle|vpa)?\b|\bvpa\b|\bvirtual payment address\b/,
        0.95,
        /\b(pin|mpin|ref|reference|transaction|txn)\b/,
      ),
    ],
  },
  micr: {
    label: 'MICR code',
    group: 'india',
    example: '400240002',
    format: /^\d{9}$/,
    rules: [p(/\bmicr ?(code|no|number)?\b/, 0.96)],
  },
  vehicleReg: {
    label: 'Vehicle registration number',
    group: 'india',
    example: 'MH12AB1234',
    format: /^[A-Z]{2}[ -]?\d{2}[ -]?[A-Z]{1,3}[ -]?\d{4}$/,
    rules: [
      p(
        /\bvehicle ?(reg(istration)?)? ?(no|number|num)?\b/,
        0.9,
        /\b(model|make|type|brand|colou?r|name|year|category|class|fuel|variant|owner|insurance|date|price)\b/,
      ),
      p(/\b(number|license|licence) plate\b|\breg(istration)? plate\b/, 0.94),
      p(/\b(rc|car|bike|two wheeler|truck) ?(no|number|num)\b/, 0.88),
    ],
  },
  uan: {
    label: 'UAN (PF number)',
    group: 'india',
    example: '101234567890',
    format: /^\d{12}$/,
    rules: [p(/\buan\b|\buniversal account number\b|\b(pf|epf) ?(no|number|account)\b|\bprovident fund\b/, 0.94)],
  },
  esic: {
    label: 'ESIC number',
    group: 'india',
    example: '31001234560000999',
    format: /^\d{17}$/,
    rules: [p(/\besic\b|\besi ?(no|number)\b|\bemployee state insurance\b/, 0.95)],
  },
  landline: {
    label: 'Landline with STD code',
    group: 'india',
    example: '022-27654321',
    format: /^(\+91[ -]?|0)?\d{2,4}[ -]?\d{6,8}$/,
    rules: [
      p(/\bland ?line\b|\bstd ?(code)?\b/, 0.95),
      p(/\b(office|residence|home|work) ?(phone|tel|telephone)( ?(no|number))?\b/, 0.9),
    ],
  },
  din: {
    label: 'DIN (director ID)',
    group: 'india',
    example: '01234567',
    format: /^\d{8}$/,
    rules: [p(/\bdin ?(no|number)?\b|\bdirector identification( number)?\b/, 0.92)],
  },
  abha: {
    label: 'ABHA health ID',
    group: 'india',
    example: '91-1234-5678-9012',
    format: /^\d{2}-?\d{4}-?\d{4}-?\d{4}$/,
    rules: [p(/\babha( ?(id|number|no|address))?\b|\bayushman( ?(bharat|card|id))?\b|\bhealth id\b|\bndhm\b/, 0.95)],
  },
  pnr: {
    label: 'PNR number',
    group: 'india',
    example: '4521897365',
    format: /^\d{10}$/,
    rules: [p(/\bpnr ?(no|number|status)?\b/, 0.96)],
  },

  // ---- person
  middleName: {
    label: 'Middle name',
    group: 'person',
    example: 'Kumar',
    rules: [p(/\b(middle ?names?|mid ?name|mname|additional name)\b/, 0.95)],
  },
  salutation: {
    label: 'Salutation',
    group: 'person',
    example: 'Mr',
    format: /^(mr|mrs|ms|miss|dr|prof|shri|smt|mx)\.?$/i,
    rules: [p(/\b(salutation|honorific|title (mr|mrs|ms))\b|\bmr ?\/? ?mrs\b/, 0.94), p(/\bprefix\b/, 0.65)],
  },
  gender: {
    label: 'Gender',
    group: 'person',
    example: 'Male',
    format: /^(male|female|other|non[- ]binary|m|f)$/i,
    rules: [p(/\b(gender|sex)\b/, 0.94)],
  },
  nickname: {
    label: 'Nickname',
    group: 'person',
    example: 'Champ',
    rules: [p(/\bnick ?names?\b|\bpet name\b|\bcalled\b/, 0.95)],
  },
  maritalStatus: {
    label: 'Marital status',
    group: 'person',
    example: 'Single',
    format: /^(single|married|divorced|widowed|separated|unmarried)$/i,
    rules: [p(/\bmarital( ?status)?\b|\bmarried\b|\brelationship status\b/, 0.93)],
  },
  fatherName: {
    label: "Father's name",
    group: 'person',
    example: 'Rajesh Sharma',
    rules: [
      p(/\bfather ?s? ?(full ?)?names?\b|\bpita ?(ka|ji)? ?(naam)?\b/, 0.96),
      p(/\bfather\b/, 0.75, /\bin law\b/),
    ],
  },
  motherName: {
    label: "Mother's name",
    group: 'person',
    example: 'Sunita Sharma',
    rules: [
      p(/\bmother ?s? ?(full ?)?names?\b|\bmata ?(ka|ji)? ?(naam)?\b|\bmaiden names?\b/, 0.96),
      p(/\bmother\b/, 0.75, /\bin law\b/),
    ],
  },
  nationality: {
    label: 'Nationality',
    group: 'person',
    example: 'Indian',
    rules: [p(/\bnationalit(y|ies)\b|\bcitizen(ship)?\b/, 0.96)],
  },
  bloodGroup: {
    label: 'Blood group',
    group: 'person',
    example: 'O+',
    format: /^(A|B|AB|O)[+-]$/,
    rules: [p(/\bblood ?(group|type)\b/, 0.96)],
  },

  // ---- contact
  altEmail: {
    label: 'Alternate email',
    group: 'contact',
    example: 'aarav.sharma482@example.com',
    rules: [
      p(
        /\b(alt|altern(ate|ative)|secondary|second|backup|recovery|other|additional) ?(e ?mail|mail)( ?(id|address))?\b|\be ?mail ?(id|address)? ?(2|two|ii)\b/,
        0.95,
      ),
    ],
  },
  altPhone: {
    label: 'Alternate phone',
    group: 'contact',
    example: '9123456780',
    format: /^[+\d][\d\s-]{6,16}$/,
    rules: [
      p(
        /\b(alt|altern(ate|ative)|secondary|second|other|emergency|guardian|additional|parent) ?(phone|mobile|mob|contact|tel|telephone|cell)( ?(no|number|num))?\b/,
        0.95,
        /\b(name|person|relation(ship)?|address|e ?mail)\b/,
      ),
      p(/\b(phone|mobile|contact) ?(no|number|num)? ?(2|two|ii)\b/, 0.9),
    ],
  },
  whatsapp: {
    label: 'WhatsApp number',
    group: 'contact',
    example: '9876543210',
    format: /^[+\d][\d\s-]{6,16}$/,
    rules: [p(/\bwhats ?app( ?(no|number|num))?\b/, 0.97)],
  },
  linkedin: {
    label: 'LinkedIn profile',
    group: 'contact',
    example: 'https://www.linkedin.com/in/aarav-sharma-482',
    format: /^https?:\/\/([a-z]+\.)?linkedin\.com\/.+/i,
    rules: [p(/\blinked ?in( ?(url|profile|link|id))?\b/, 0.97)],
  },
  twitter: {
    label: 'X / Twitter handle',
    group: 'contact',
    example: '@aarav_sharma42',
    format: /^@?\w{1,15}$/,
    rules: [p(/\btwitter( ?(handle|id|username|url|profile))?\b|\bx ?\(twitter\)|\bx handle\b/, 0.96, NOT_URL)],
  },
  telegram: {
    label: 'Telegram handle',
    group: 'contact',
    example: '@aaravsharma_42',
    format: /^@?\w{5,32}$/,
    rules: [p(/\btelegram( ?(id|handle|username|no|number))?\b/, 0.96)],
  },

  // ---- address
  landmark: {
    label: 'Landmark',
    group: 'address',
    example: 'Near City Mall',
    rules: [p(/\blandmark\b|\bnear(by)? ?(landmark|location)\b/, 0.96)],
  },
  district: {
    label: 'District',
    group: 'address',
    example: 'Pune',
    rules: [p(/\bdistrict\b|\bzila\b|\btehsil\b|\btaluk[a]?\b/, 0.94)],
  },
  latitude: {
    label: 'Latitude',
    group: 'address',
    example: '19.076090',
    format: /^-?([0-8]?\d(\.\d+)?|90(\.0+)?)$/,
    rules: [p(/\blat(itude)?\b/, 0.93)],
  },
  longitude: {
    label: 'Longitude',
    group: 'address',
    example: '72.877426',
    format: /^-?(1[0-7]\d(\.\d+)?|\d{1,2}(\.\d+)?|180(\.0+)?)$/,
    rules: [p(/\b(longitude|lng|lon)\b/, 0.93)],
  },
  flatNo: {
    label: 'Flat / house number',
    group: 'address',
    example: 'B-402',
    rules: [p(/\b(flat|house|door|plot|building|apartment|apt|room|unit) ?(no|number|num|#)\b/, 0.93)],
  },
  locality: {
    label: 'Locality / area',
    group: 'address',
    example: 'Andheri West',
    rules: [p(/\b(locality|neighbou?rhood|colony|sector|society|ward|mohalla)\b/, 0.93)],
  },

  // ---- work and education
  department: {
    label: 'Department',
    group: 'work',
    example: 'Engineering',
    rules: [p(/\b(department|dept|division)\b/, 0.93)],
  },
  employeeId: {
    label: 'Staff / employee number',
    group: 'work',
    example: 'EMP48213',
    rules: [p(/\b(employee|emp|staff|worker|associate) ?(id|no|number|code|num)\b/, 0.95)],
  },
  salary: {
    label: 'Salary / income',
    group: 'work',
    example: '850000',
    format: /^\d{1,9}(\.\d+)?$/,
    rules: [p(/\b(salary|ctc|compensation|income|package|remuneration|earnings?|wages?)\b/, 0.92)],
  },
  experience: {
    label: 'Years of experience',
    group: 'work',
    example: '6',
    format: /^\d{1,2}(\.\d)?$/,
    rules: [
      p(
        /\b(years? of (work )?experience|total experience|work experience (in )?years?|experience (in )?years?|yoe)\b|\bexp(erience)? ?\(? ?(yrs|years)\)?/,
        0.94,
      ),
    ],
  },
  qualification: {
    label: 'Qualification',
    group: 'work',
    example: 'B.Tech',
    rules: [
      p(
        /\b(qualifications?|education(al)?( level| qualification)?|highest (qualification|degree|education)|degree)\b/,
        0.92,
      ),
    ],
  },
  college: {
    label: 'College / university',
    group: 'work',
    example: 'Greenfield Institute of Technology',
    rules: [
      p(
        /\b(college|university|school|alma mater|institute name)( ?name)?\b/,
        0.93,
        /\b(phone|mobile|contact|tel|e ?mail|address|city|state|code|type|website|url|id|fees?)\b/,
      ),
    ],
  },
  gradYear: {
    label: 'Graduation year',
    group: 'work',
    example: '2018',
    format: /^(19|20)\d{2}$/,
    rules: [
      p(
        /\b(graduation ?year|year of (graduation|passing|completion)|passing year|pass ?out ?year|grad ?year|completion year|batch year)\b/,
        0.96,
      ),
    ],
  },
  rollNumber: {
    label: 'Roll / student number',
    group: 'work',
    example: '21CS104',
    rules: [
      p(/\b(roll ?(no|number|num)|enrol?l?ment ?(no|number)?|student ?(id|no|number)|admission ?(no|number))\b/, 0.95),
    ],
  },
  marks: {
    label: 'Marks / CGPA',
    group: 'work',
    example: '78',
    format: /^\d{1,3}(\.\d+)?$/,
    rules: [p(/\b(marks|cgpa|gpa|aggregate|sgpa|marks obtained|percentage (of )?marks)\b/, 0.93)],
  },
  skills: {
    label: 'Skills',
    group: 'work',
    example: 'JavaScript, SQL, Communication',
    rules: [p(/\b(skills?|key skills|technical skills|expertise|competenc(y|ies)|technologies)\b/, 0.9)],
  },

  // ---- payment and orders
  cardholder: {
    label: 'Cardholder name',
    group: 'payment',
    example: 'AARAV SHARMA',
    rules: [p(/\b(name on card|card ?holders?( name)?|holders? name|cardholder ?name)\b/, 0.96)],
  },
  bankName: {
    label: 'Bank name',
    group: 'payment',
    example: 'HDFC Bank',
    rules: [p(/\bbank ?name\b|\bname of (the )?bank\b/, 0.96), p(/^bank$/, 0.8)],
  },
  branchName: {
    label: 'Branch name',
    group: 'payment',
    example: 'Pune Main Branch',
    rules: [p(/\bbranch( ?(name|location))?\b/, 0.92, /\b(code|ifsc|phone|address|manager|contact|e ?mail)\b/)],
  },
  iban: {
    label: 'IBAN',
    group: 'payment',
    example: 'DE89 3704 0044 0532 0130 00',
    format: /^[A-Z]{2}\d{2}[A-Z0-9 ]{11,40}$/,
    rules: [p(/\biban\b/, 0.97)],
  },
  swift: {
    label: 'SWIFT / BIC code',
    group: 'payment',
    example: 'HDFCINBB',
    format: /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/,
    rules: [p(/\bswift( ?(code|bic))?\b|\bbic( ?code)?\b/, 0.96)],
  },
  invoiceNo: {
    label: 'Invoice / order number',
    group: 'payment',
    example: 'INV-2026-48213',
    format: /^[A-Za-z0-9][A-Za-z0-9/_-]{2,29}$/,
    rules: [
      p(
        /\b(invoice ?(no|number|num|#|id)?|order ?(id|no|number|num|ref)|bill ?(no|number)|receipt ?(no|number)|purchase order|po ?(no|number))\b/,
        0.92,
        /\b(date|amount|total|value|name|address|type|status|price|currency|due)\b/,
      ),
    ],
  },
  utr: {
    label: 'UTR / transaction reference',
    group: 'payment',
    example: '412398765012',
    format: /^(\d{12}|[A-Za-z0-9]{16,22})$/,
    rules: [
      p(
        /\b(utr ?(no|number)?|transaction ?(id|ref(erence)?|no|number)|txn ?(id|no|ref)|upi ?ref(erence)?|rrn)\b/,
        0.93,
      ),
    ],
  },

  // ---- account and security
  pin: {
    label: 'PIN',
    group: 'account',
    example: '4821',
    format: /^\d{4}(\d{2})?$/,
    rules: [
      p(
        /\b(atm|debit|card|upi|mpin|tpin|transaction|security|secret|login|4 digit|6 digit|four digit|six digit) ?pin\b|\bmpin\b|\btpin\b/,
        0.93,
      ),
    ],
  },
  securityAnswer: {
    label: 'Security answer',
    group: 'account',
    example: 'Sunrise',
    rules: [p(/\bsecurity ?(answer|question answer)\b|\banswer to (your )?security\b|\bsecret answer\b/, 0.94)],
  },
  referralCode: {
    label: 'Referral / coupon code',
    group: 'account',
    example: 'AARA4821',
    format: /^[A-Za-z0-9-]{4,20}$/,
    rules: [
      p(
        /\b(referr?al ?(code|id)|invite ?code|promo ?code|coupon ?code|voucher ?code|discount ?code|gift ?code|refer ?code|offer ?code)\b/,
        0.94,
      ),
    ],
  },

  // ---- dates
  futureDate: {
    label: 'Future date',
    group: 'dates',
    example: '2026-12-15',
    rules: [
      p(
        /\b(future date|expected date|due date|target date|valid from|start date|effective date|joining date|travel date|journey date|from date|check ?in( date)?|delivery date|date of (joining|arrival|departure|travel|journey|event|delivery))\b/,
        0.88,
        /\btime\b/,
      ),
      p(
        /\b(passport|licen[cs]e|policy|visa|insurance|certificate|contract|warranty|permit|medicine|product|batch|document|membership|subscription|lease)\b.*\b(expiry|expiration|expires?|valid (till|until|up ?to|to|thru))\b/,
        0.95,
      ),
      p(
        /\b(expiry|expiration|expires?|valid (till|until|up ?to|to|thru))\b.*\b(passport|licen[cs]e|policy|visa|insurance|certificate|contract|warranty|permit|document)\b/,
        0.95,
      ),
    ],
  },
  pastDate: {
    label: 'Past date',
    group: 'dates',
    example: '2026-03-02',
    rules: [
      p(
        /\b(past date|issue date|issued on|purchase date|incident date|date of loss|invoice date|marriage date|anniversary|date of (issue|purchase|incident|accident|marriage|passing))\b/,
        0.88,
      ),
    ],
  },
  appointmentDate: {
    label: 'Appointment date',
    group: 'dates',
    example: '2026-11-25',
    rules: [
      p(
        /\b(appointment( date)?|date of appointment|booking date|reservation date|slot date|preferred date|meeting date|visit date|scheduled? date|interview date)\b/,
        0.9,
        /\btime\b/,
      ),
    ],
  },

  // ---- technical and general
  quantity: {
    label: 'Quantity',
    group: 'tech',
    example: '2',
    format: /^[1-9]\d{0,3}$/,
    rules: [
      p(
        /\b(quantity|qty|no of (items|units|pieces)|number of (items|units|pieces|tickets|guests|persons|people|members|adults|children|rooms|passengers)|units|pieces)\b/,
        0.92,
      ),
    ],
  },
  rating: {
    label: 'Rating (1 to 5)',
    group: 'tech',
    example: '4',
    format: /^[1-5]$/,
    rules: [p(/\b(rating|rate us|stars?|rate (your|the))\b/, 0.9)],
  },
  percentage: {
    label: 'Percentage',
    group: 'tech',
    example: '45',
    format: /^(100|\d{1,2})(\.\d+)?$/,
    rules: [p(/\b(percent(age)?|pct)\b/, 0.82, /\bmarks\b/), p(/%/, 0.5)],
  },
  subject: {
    label: 'Subject',
    group: 'tech',
    example: 'Question about my order',
    rules: [p(/\b(subject( line)?|topic|regarding|mail subject)\b/, 0.9)],
  },
  uuid: {
    label: 'UUID',
    group: 'tech',
    example: '3f2b8c1e-5d4a-4e9b-8a7c-1d2e3f4a5b6c',
    format: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    rules: [p(/\b(uuid|guid|unique ?id(entifier)?|request ?id|correlation ?id)\b/, 0.93)],
  },
  ip: {
    label: 'IP address',
    group: 'tech',
    example: '192.168.1.24',
    format: /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/,
    rules: [p(/\bip ?(address|addr)?\b|\bipv4\b|\b(host|server) ?ip\b/, 0.93)],
  },
  mac: {
    label: 'MAC address',
    group: 'tech',
    example: '02:1A:2B:3C:4D:5E',
    format: /^([0-9A-F]{2}[:-]){5}[0-9A-F]{2}$/i,
    rules: [p(/\bmac ?(address|addr|id)\b/, 0.96)],
  },
  imei: {
    label: 'IMEI',
    group: 'tech',
    example: '356938035643809',
    format: /^\d{15}$/,
    rules: [p(/\bimei ?(no|number|1|2)?\b/, 0.96)],
  },
  ssn: {
    label: 'US Social Security number (test)',
    group: 'tech',
    example: '912-34-5678',
    format: /^\d{3}-?\d{2}-?\d{4}$/,
    rules: [p(/\bssn\b|\bsocial security( ?(no|number|num))?\b/, 0.96)],
  },
  isbn: {
    label: 'ISBN',
    group: 'tech',
    example: '978-0-306-40615-7',
    format: /^(97[89])-?\d{1,5}-?\d{1,7}-?\d{1,7}-?\d$|^\d{13}$/,
    rules: [p(/\bisbn( ?1[03])?\b/, 0.96)],
  },
};

/** Keyword rules for the extra types, in the same shape detection uses. */
export const EXTRA_RULES: Partial<Record<ExtraFieldType, Pattern[]>> = Object.fromEntries(
  (Object.entries(EXTRA_FIELDS) as [ExtraFieldType, ExtraMeta][]).map(([type, m]) => [type, m.rules]),
) as Partial<Record<ExtraFieldType, Pattern[]>>;
