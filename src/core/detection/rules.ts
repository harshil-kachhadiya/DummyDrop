import { EXTRA_RULES, type Pattern } from '../extraFields';
import type { FieldType } from '../types';

/**
 * Keyword rules. Every regex runs against *normalized* text (lowercase words,
 * camelCase/snake split), so `\b` works and "fName", "f_name" and "f name" are
 * the same thing. Strength (s) is how strongly a hit implies the type.
 */
export type { Pattern };

type Rules = Partial<Record<FieldType, Pattern[]>>;

const p = (re: RegExp, s: number, unless?: RegExp): Pattern => ({ re, s, ...(unless ? { unless } : {}) });

/** Words that turn a bare "name" into something that is not a person's name. */
const NOT_PERSON_NAME =
  /\b(first|last|given|fore|sur|family|middle|nick|father|mother|spouse|company|business|org|organi[sz]ation|user|login|account|bank|branch|domain|host|file|display|street|city|state|country|product|project|team|group|school|college|university|brand|page|site|event|coupon|promo|item|shop|store|server|screen|profile|tag|list|role|title|pet|child|kids?|referr?er?|reference|nominee|beneficiary|emergency|cardholder|card)\b/;

/** "... card number" that is some other kind of card. */
const NOT_CARD =
  /\b(aadhaar|aadhar|adhar|pan|identity|gift|health|ration|voter|library|loyalty|membership|sim|license|licence|insurance)\b/;

/** "Name as per Aadhaar", "GST rate", "PAN issue date": about the ID, not the ID. */
const NOT_THE_ID_ITSELF =
  /\b(name|dob|birth|address|date|rate|amount|percent(age)?|type|state|photo|image|copy|upload|status|registered)\b/;

/** Things other than a payment card that expire. */
const OTHER_EXPIRY =
  /\b(passport|licen[cs]e|policy|visa|insurance|certificate|contract|warranty|permit|medicine|product|batch|coupon|offer|document|membership|subscription|lease)\b/;

const NOT_COMPANY_FIELD =
  /\b(website|web ?site|site|url|email|e mail|mail|phone|mobile|address|size|type|logo|id|number|no)\b/;

export const RULES: Rules = {
  ...EXTRA_RULES,
  firstName: [
    p(/\b(first|given|fore) ?names?\b/, 0.95),
    p(/\bf ?name\b|\bfirst ?nm\b|\bfirstname\b|\bfname\b/, 0.92),
    p(/\bpehla naam\b|\bnaam pehla\b/, 0.85),
    p(/^first$/, 0.7),
  ],
  lastName: [
    p(/\b(last|sur|family) ?names?\b/, 0.95),
    p(/\bl ?name\b|\blast ?nm\b|\blname\b|\blastname\b/, 0.92),
    p(/\bsurname\b/, 0.95),
    p(/^last$/, 0.7),
  ],
  fullName: [
    p(
      /\b(full|complete|your|customer|applicant|contact|candidate|legal|guest|visitor|sender|recipient|passenger|patient|student|employee) ?names?\b/,
      0.9,
    ),
    p(/\b(account holder|name as per|name of (the )?(applicant|person|candidate))\b/, 0.9),
    p(/\bnaam\b|\bpura naam\b/, 0.8),
    p(/\b(spouse|guardian|parent|husband|wife)s? ?(name|naam)\b/, 0.55),
    p(/\bcontact person\b/, 0.7),
    p(/\bname\b/, 0.5, NOT_PERSON_NAME),
    // A field labelled just "Name" is, on sign-up and contact forms, the person's full name.
    p(/^name$/, 0.7),
  ],
  username: [
    p(
      /\b(user ?names?|uname|usr ?name|user ?id|userid|login ?(id|name)?|handle|screen ?name|display ?name|username)\b/,
      0.92,
    ),
    p(/^user$/, 0.5),
  ],
  email: [
    p(/\be ?mail\b|\bemails?\b|\bemail ?(id|address|addr)\b/, 0.95),
    p(/\bmail ?(id|address)\b/, 0.9),
    p(/\bmail\b/, 0.6),
  ],
  password: [p(/\b(pass ?words?|passwd|pwd|passcode|pass)\b/, 0.92), p(/\bsecret\b/, 0.4)],
  phone: [
    p(
      /\b(phone|telephone|tel|mobile|mobil|cell(phone)?|contact ?(no|number|num|nos))\b/,
      0.92,
      /\b(country|dial(ling)?|isd|calling) ?code\b/,
    ),
    p(/\b(mob|ph|mno|phno|mobno|ph ?(no|num|number)|mob ?(no|num|number)|mobile ?(no|num|number))\b/, 0.88),
    p(
      /\bcontact\b/,
      0.5,
      /\b(name|person|relation(ship)?|address|e ?mail|reason|method|mode|time|date|preference|type|us|form|subject)\b/,
    ),
    p(/\bsampark\b/, 0.6),
  ],
  pincode: [
    p(/\b(pin ?code|pincode|zip ?(code)?|zipcode|postal ?code|post ?code|postcode|postalcode)\b/, 0.93),
    p(/\bpostal\b/, 0.85, /\b(address|addr|office)\b/),
    p(
      /\bpin\b/,
      0.7,
      /\b(atm|debit|card|mpin|secure|security|login|transaction|txn|upi|tpin|otp|new|confirm|reset|change)\b/,
    ),
    p(/\barea ?(pin|code)\b/, 0.85),
  ],
  address1: [
    p(/\b(address ?(line)? ?(1|one|i)|addr ?(line)? ?1|address1|addr1|street ?address|street ?addr)\b/, 0.95),
    p(
      /\b(address|addr|residential address|billing address|shipping address|current address|permanent address|postal address|home address|mailing address|delivery address)\b/,
      0.7,
      /\b(email|e mail|mail|ip|web|2|two|ii|line 2|website)\b/,
    ),
    p(/\b(street|house|flat|building ?name|plot)\b/, 0.7, /\b(no|number|num)\b/),
    p(/\bpata\b|\bghar ka pata\b/, 0.8),
  ],
  address2: [
    p(
      /\b(address ?(line)? ?(2|two|ii)|addr ?(line)? ?2|address2|addr2|apt|suite|unit|apartment|near ?by|nearby|area)\b/,
      0.9,
      /\b(colony|locality|sector|society|ward|mohalla|landmark|text area|area ?(code|pin)|(carpet|built ?up|plot|land|total) area|area (in|of|sq)|price|rate|cost|per unit|amount|measure(ment)?|business unit|units? (of|sold))\b/,
    ),
    p(/\b(address ?line ?3|address3)\b/, 0.6),
  ],
  city: [
    p(/\b(city|town|shehar|sheher|village|municipality|suburb)\b/, 0.93),
    p(/\b(place of birth|birth ?place)\b/, 0.88),
  ],
  state: [p(/\b(state|province|rajya|prefecture|county|state ?(province|region))\b/, 0.93), p(/\bregion\b/, 0.6)],
  country: [p(/\b(country|nation|desh|country ?name)\b/, 0.93)],
  company: [
    p(
      /\b(company|organi[sz]ation|organi[sz]ation ?name|employer|firm|workplace|corporate|business ?name|institution|startup|company ?name|org ?name)\b/,
      0.9,
      NOT_COMPANY_FIELD,
    ),
    p(/\b(business|org)\b/, 0.6),
    p(/\b(gst (registered|holder)|registered|trade|firm) name\b/, 0.93),
  ],
  jobTitle: [
    p(
      /\b(job ?title|designation|occupation|profession|current role|position held|job role|work title|jobtitle)\b/,
      0.95,
    ),
    p(/\bposition\b/, 0.6),
    p(/\brole\b/, 0.5),
    p(/\btitle\b/, 0.4),
  ],
  dob: [
    p(/\b(dob|d o b|date of birth|birth ?date|birthday|bday|born on|janm ?(tithi|din)?|date ?birth|birthdate)\b/, 0.95),
    p(/\bbirth\b/, 0.8, /\b(place|city|town|country|state|district|time|certificate|name|weight|order|mark)\b/),
  ],
  currentDate: [
    p(/\b(current|system|todays?|today s|present) date\b|\bdate today\b|\bdate (of )?today\b/, 0.92),
    p(
      /\b(date of (receipt|submission|application|request|complaint|filing|enquiry|inquiry|registration)|(receipt|submission|application|request|complaint|filing|registration|enquiry|inquiry) date)\b/,
      0.78,
    ),
  ],
  currentTime: [p(/\b(current|system|present) time\b|\btime now\b|\bnow time\b|\btime today\b/, 0.92)],
  randomTime: [
    p(
      /\b(appointment|meeting|preferred|start|end|pickup|pick up|delivery|call|visit|booking|arrival|departure|check in|check out|opening|closing) time\b|\btime slot\b/,
      0.8,
    ),
  ],
  age: [p(/\b(age|umar|umr|your age)\b/, 0.88)],
  website: [
    p(/\b(website|web ?site|url|homepage|web ?page|portfolio|blog|git ?hub|web address|company site|link)\b/, 0.88),
    p(/\bsite\b/, 0.5),
  ],
  cardNumber: [
    p(/\b(card|cc|credit card|debit card|ccn)\s?(number|no|num|#|nr)\b/, 0.95, NOT_CARD),
    p(/\bcc ?num\b|\bcardnumber\b|\bccnumber\b|\bpan number card\b/, 0.95),
    p(/\b(credit|debit) card\b/, 0.7),
  ],
  cardExpiry: [
    p(
      /\b(expiry|expiration|expire|expires|exp ?(date)?|valid (thru|through|till|until)|mm ?yy|exp ?(mm|yy|month|year)|expiry date|cc exp)\b/,
      0.93,
      OTHER_EXPIRY,
    ),
    // "dd mm yyyy" is a full date, not a card expiry.
    p(/\bmm\s?\/?\s?yy(yy)?\b/, 0.85, /\bdd\b/),
  ],
  cvv: [
    p(
      /\b(cvv2?|cvc2?|csc|card id|cvn|security code|card (verification|security)( code| number| value)?|cvv ?(code|number))\b/,
      0.95,
    ),
  ],
  otp: [
    p(
      /\b(otp|one ?time ?(password|pin|code|passcode)|verification code|verify code|auth(entication)? code|sms code|2fa|mfa|login code|confirmation code|enter code|passcode sent)\b/,
      0.93,
    ),
    p(/\bcode\b/, 0.38),
  ],
  aadhaar: [p(/\b(aadhaar|aadhar|adhar|adhaar|uidai|uid|aadhaar ?(no|number|card))\b/, 0.95, NOT_THE_ID_ITSELF)],
  pan: [p(/\b(pan|pan ?(no|number|card)|permanent account number|pancard)\b/, 0.92, NOT_THE_ID_ITSELF)],
  gstin: [p(/\b(gstin|gst ?(no|number|id|in)?|gst|gstn)\b/, 0.95, NOT_THE_ID_ITSELF)],
  ifsc: [p(/\b(ifsc|ifs code|ifsc ?code|bank ifsc|ifscode)\b/, 0.96)],
  bankAccount: [
    p(
      /\b(account ?(no|number|num|#|nr)|acc ?(no|number|num)|a c ?(no|number)?|bank ?account|acct ?(no|number)?|savings account|current account)\b/,
      0.92,
    ),
    p(/\baccount\b/, 0.4),
  ],
  longText: [
    p(
      /\b(message|comments?|description|bio|about( you| me)?|notes?|remarks?|feedback|details|cover letter|summary|queries|query|enquiry|inquiry|suggestions?|reason|additional info(rmation)?|tell us|how can we help|objective|special requests?|instructions?|your story|biography)\b/,
      0.82,
    ),
    p(/\bexperience\b/, 0.82, /\b(years?|yrs?|total)\b/),
  ],
};

/** `autocomplete` tokens (HTML spec) -> field type. */
export const AUTOCOMPLETE: Record<string, FieldType> = {
  name: 'fullName',
  'cc-name': 'fullName',
  'given-name': 'firstName',
  'additional-name': 'middleName',
  'family-name': 'lastName',
  username: 'username',
  email: 'email',
  'new-password': 'password',
  'current-password': 'password',
  'one-time-code': 'otp',
  tel: 'phone',
  'tel-national': 'phone',
  'tel-local': 'phone',
  'postal-code': 'pincode',
  'street-address': 'address1',
  'address-line1': 'address1',
  'address-line2': 'address2',
  'address-line3': 'address2',
  'address-level2': 'city',
  'address-level1': 'state',
  country: 'country',
  'country-name': 'country',
  organization: 'company',
  'organization-title': 'jobTitle',
  bday: 'dob',
  'bday-day': 'dob',
  'bday-month': 'dob',
  'bday-year': 'dob',
  sex: 'gender',
  'honorific-prefix': 'salutation',
  nickname: 'nickname',
  'tel-country-code': 'country',
  url: 'website',
  'cc-number': 'cardNumber',
  'cc-exp': 'cardExpiry',
  'cc-exp-month': 'cardExpiry',
  'cc-exp-year': 'cardExpiry',
  'cc-csc': 'cvv',
};

/** `type` attribute -> field type (strength). */
export const INPUT_TYPE_HINTS: Record<string, [FieldType, number]> = {
  email: ['email', 0.95],
  password: ['password', 0.8],
  tel: ['phone', 0.9],
  url: ['website', 0.95],
};

/** Known placeholder shapes. */
export const PLACEHOLDER_SHAPES: [RegExp, FieldType, number][] = [
  [/@[a-z0-9-]+\.[a-z]{2,}/i, 'email', 0.75],
  [/^\+?\d{1,3}[\s-]?\d{3,5}[\s-]?\d{4,6}$/, 'phone', 0.5],
  [/\b(dd ?[/-] ?mm ?[/-] ?yyyy|mm ?[/-] ?dd ?[/-] ?yyyy|yyyy ?- ?mm ?- ?dd)\b/i, 'currentDate', 0.35],
  [/^(https?:\/\/|www\.)/i, 'website', 0.7],
];

/** HTML `pattern` shapes that give away structured Indian IDs. */
export const PATTERN_SHAPES: [RegExp, FieldType, number][] = [
  [/\[A-Z\]\{5\}\[0-9\]\{4\}\[A-Z\]|\[A-Z\]\{5\}\\d\{4\}\[A-Z\]/, 'pan', 0.85],
  [/\[A-Z\]\{4\}0/, 'ifsc', 0.85],
  [/\[6-9\]\\d\{9\}|\[6-9\]\[0-9\]\{9\}/, 'phone', 0.7],
];

/** Select option vocab that identifies a country / state list. */
export const OPTION_HINTS: [RegExp, FieldType, number][] = [
  [
    /\bindia\b.*\b(united states|united kingdom|canada|australia)\b|\b(united states|united kingdom)\b.*\bindia\b/s,
    'country',
    0.8,
  ],
  [/\b(maharashtra|karnataka|tamil nadu|gujarat)\b/, 'state', 0.8],
  [/\b(california|texas|new york|florida)\b/, 'state', 0.7],
  [/\bmr\b.*\b(mrs|ms|miss)\b|\b(mrs|ms|miss)\b.*\bmr\b/s, 'salutation', 0.9],
  [/\bmale\b.*\bfemale\b|\bfemale\b.*\bmale\b/s, 'gender', 0.85],
];
