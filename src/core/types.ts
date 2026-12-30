/** Shared domain types. Kept dependency-free so every layer can import them. */

export const CORE_FIELD_TYPES = [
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

/**
 * More field types with real, fixed formats: Indian IDs, person details, contact handles, address parts, work and
 * study details, payment references, account helpers, relative dates and technical identifiers.
 */
export const EXTRA_FIELD_TYPES = [
  // Indian IDs and finance
  'drivingLicence',
  'voterId',
  'passport',
  'tan',
  'cin',
  'udyam',
  'upi',
  'micr',
  'vehicleReg',
  'uan',
  'esic',
  'landline',
  'din',
  'abha',
  'pnr',
  // person
  'middleName',
  'salutation',
  'gender',
  'nickname',
  'maritalStatus',
  'fatherName',
  'motherName',
  'nationality',
  'bloodGroup',
  // contact
  'altEmail',
  'altPhone',
  'whatsapp',
  'linkedin',
  'twitter',
  'telegram',
  // address
  'landmark',
  'district',
  'latitude',
  'longitude',
  'flatNo',
  'locality',
  // work and education
  'department',
  'employeeId',
  'salary',
  'experience',
  'qualification',
  'college',
  'gradYear',
  'rollNumber',
  'marks',
  'skills',
  // payment and orders
  'cardholder',
  'bankName',
  'branchName',
  'iban',
  'swift',
  'invoiceNo',
  'utr',
  // account and security
  'pin',
  'securityAnswer',
  'referralCode',
  // dates
  'futureDate',
  'pastDate',
  'appointmentDate',
  // technical and general
  'quantity',
  'rating',
  'percentage',
  'subject',
  'uuid',
  'ip',
  'mac',
  'imei',
  'ssn',
  'isbn',
] as const;
export type ExtraFieldType = (typeof EXTRA_FIELD_TYPES)[number];

/** Types whose value Record never saves, whether FillWink detected the type or the user chose it. */
export const NEVER_RECORDED_TYPES: ReadonlySet<string> = new Set<CoreFieldType | ExtraFieldType>([
  'password',
  'pin',
  'securityAnswer',
  'cardNumber',
  'cardExpiry',
  'cvv',
  'otp',
]);

/** The built-in types that came first (the ones a profile has a box for). */
export type CoreFieldType = (typeof CORE_FIELD_TYPES)[number];

export const FIELD_TYPES = [...CORE_FIELD_TYPES, ...EXTRA_FIELD_TYPES] as const;
export type FieldType = CoreFieldType | ExtraFieldType;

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
