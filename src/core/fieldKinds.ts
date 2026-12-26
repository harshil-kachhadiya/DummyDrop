import type { FieldType } from './types';

/** Types whose value is a plain number, so a number input can hold them. */
export const NUMERIC_TYPES: ReadonlySet<FieldType> = new Set<FieldType>([
  'age',
  'pincode',
  'phone',
  'altPhone',
  'whatsapp',
  'landline',
  'otp',
  'cvv',
  'cardNumber',
  'aadhaar',
  'bankAccount',
  'pin',
  'quantity',
  'rating',
  'percentage',
  'salary',
  'experience',
  'gradYear',
  'marks',
  'latitude',
  'longitude',
  'micr',
  'uan',
  'esic',
  'din',
  'abha',
  'pnr',
  'utr',
  'imei',
  'isbn',
  'ssn',
]);

/** Types whose value is a calendar date. */
export const DATE_TYPES: ReadonlySet<FieldType> = new Set<FieldType>([
  'dob',
  'currentDate',
  'futureDate',
  'pastDate',
  'appointmentDate',
]);

export const TIME_TYPES: ReadonlySet<FieldType> = new Set<FieldType>(['currentTime', 'randomTime']);

/** The browser's own date and time pickers. */
export const PICKER_INPUTS: ReadonlySet<string> = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

/** One piece of a value that a page splits over several controls. */
export type ValuePart = 'day' | 'month' | 'year' | 'code' | 'dial';

/** Could this type go into this kind of input at all? Text-like inputs can hold anything. */
export function inputCanHold(inputType: string, type: FieldType): boolean {
  switch (inputType) {
    case 'number':
      // A date may be split over number boxes (day, month, year).
      return NUMERIC_TYPES.has(type) || DATE_TYPES.has(type) || type === 'cardExpiry';
    case 'time':
      return TIME_TYPES.has(type);
    case 'date':
    case 'week':
      return DATE_TYPES.has(type) || type === 'cardExpiry';
    case 'month':
      return DATE_TYPES.has(type) || type === 'cardExpiry';
    case 'datetime-local':
      return DATE_TYPES.has(type) || TIME_TYPES.has(type) || type === 'cardExpiry';
    default:
      return true;
  }
}
