/** Shared domain types. Kept dependency-free so every layer can import them. */

export const FIELD_TYPES = [
  'firstName',
  'lastName',
  'fullName',
  'username',
  'email',
  'password',
  'phone',
  'pincode',
  'address1',
  'address2',
  'city',
  'state',
  'country',
  'company',
  'jobTitle',
  'dob',
  'age',
  'website',
  'cardNumber',
  'cardExpiry',
  'cvv',
  'otp',
  'aadhaar',
  'pan',
  'gstin',
  'ifsc',
  'bankAccount',
  'longText',
  'currentDate',
  'currentTime',
  'randomTime',
  'unknown',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export type FillMode = 'dummy' | 'mine' | 'randomMine';

/** A field type the user made up ("Employee ID"). Stored and passed around as `custom:<id>`. */
export type CustomChoice = `custom:${string}`;
/** What a field can be filled as: a built-in type or one of the user's own. */
export type FieldChoice = FieldType | CustomChoice;

const CUSTOM_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const customChoice = (id: string): CustomChoice => `custom:${id}`;
export const isCustomId = (id: unknown): id is string => typeof id === 'string' && CUSTOM_ID.test(id);
export const isCustomChoice = (v: unknown): v is CustomChoice =>
  typeof v === 'string' && v.startsWith('custom:') && CUSTOM_ID.test(v.slice(7));
export const customIdOf = (c: CustomChoice): string => c.slice(7);

export interface Constraints {
  maxLength?: number;
  minLength?: number;
  min?: string;
  max?: string;
  step?: string;
  pattern?: string;
  required?: boolean;
}
