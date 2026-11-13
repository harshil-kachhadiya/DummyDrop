import { EXTRA_FIELDS, FIELD_GROUPS, type FieldGroup } from './extraFields';
import { EXTRA_FIELD_TYPES, type CoreFieldType, type ExtraFieldType, type FieldType } from './types';

/** Human-readable labels, shared by the UI and by "skipped because..." messages. */
const CORE_LABELS: Record<CoreFieldType, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  fullName: 'Full name',
  username: 'Username',
  email: 'Email',
  password: 'Password',
  phone: 'Phone',
  pincode: 'Pincode / ZIP',
  address1: 'Address line 1',
  address2: 'Address line 2',
  city: 'City',
  state: 'State',
  country: 'Country',
  company: 'Company',
  jobTitle: 'Job title',
  dob: 'Date of birth',
  age: 'Age',
  website: 'Website URL',
  cardNumber: 'Card number',
  cardExpiry: 'Card expiry',
  cvv: 'CVV',
  otp: 'OTP',
  aadhaar: 'Aadhaar-style number',
  pan: 'PAN-style number',
  gstin: 'GSTIN',
  ifsc: 'IFSC',
  bankAccount: 'Bank account number',
  longText: 'Long text',
  currentDate: 'Current date',
  currentTime: 'Current time',
  randomTime: 'Random time',
  unknown: 'Unknown',
};

const extraLabels = Object.fromEntries(EXTRA_FIELD_TYPES.map((t) => [t, EXTRA_FIELDS[t].label])) as Record<
  ExtraFieldType,
  string
>;

/** Human-readable labels, shared by the UI and by "skipped because..." messages. */
export const FIELD_LABELS: Record<FieldType, string> = { ...CORE_LABELS, ...extraLabels };

const extraExamples = Object.fromEntries(EXTRA_FIELD_TYPES.map((t) => [t, EXTRA_FIELDS[t].example])) as Record<
  ExtraFieldType,
  string
>;

/** Example values shown as placeholders in settings. */
export const FIELD_EXAMPLES: Partial<Record<FieldType, string>> = {
  ...extraExamples,
  firstName: 'Aarav',
  lastName: 'Sharma',
  fullName: 'Aarav Sharma',
  username: 'aarav.sharma42',
  email: 'aarav@example.com',
  password: 'Str0ng!Passw0rd',
  phone: '9876543210',
  pincode: '400001',
  address1: '12, MG Road',
  address2: 'Near City Mall',
  city: 'Mumbai',
  state: 'Maharashtra',
  country: 'India',
  company: 'Bluepeak Technologies Pvt Ltd',
  jobTitle: 'Software Engineer',
  dob: '1994-07-21',
  age: '31',
  website: 'https://www.example.com',
  cardNumber: '4111 1111 1111 1111',
  cardExpiry: '08/29',
  cvv: '123',
  otp: '123456',
  aadhaar: '2363 0000 0000',
  pan: 'ABCPS1234F',
  gstin: '27ABCPS1234F1Z5',
  ifsc: 'HDFC0001234',
  bankAccount: '123456789012',
  longText: 'A short paragraph of text.',
};

const CORE_GROUPS: Record<CoreFieldType, FieldGroup> = {
  firstName: 'person',
  lastName: 'person',
  fullName: 'person',
  dob: 'person',
  age: 'person',
  email: 'contact',
  phone: 'contact',
  website: 'contact',
  address1: 'address',
  address2: 'address',
  city: 'address',
  state: 'address',
  country: 'address',
  pincode: 'address',
  company: 'work',
  jobTitle: 'work',
  cardNumber: 'payment',
  cardExpiry: 'payment',
  cvv: 'payment',
  bankAccount: 'payment',
  ifsc: 'payment',
  aadhaar: 'india',
  pan: 'india',
  gstin: 'india',
  username: 'account',
  password: 'account',
  otp: 'account',
  currentDate: 'dates',
  currentTime: 'dates',
  randomTime: 'dates',
  longText: 'tech',
  unknown: 'tech',
};

/** The group a field type is listed under in menus and settings. */
export function groupOf(type: FieldType): FieldGroup {
  return type in EXTRA_FIELDS ? EXTRA_FIELDS[type as ExtraFieldType].group : CORE_GROUPS[type as CoreFieldType];
}

export { FIELD_GROUPS };
