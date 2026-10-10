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
  'unknown',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export type FillMode = 'dummy' | 'mine' | 'randomMine';

export interface Constraints {
  maxLength?: number;
  minLength?: number;
  min?: string;
  max?: string;
  step?: string;
  pattern?: string;
  required?: boolean;
}
