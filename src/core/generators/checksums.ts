/** Checksum helpers: Luhn (cards), Verhoeff (Aadhaar-style), GSTIN mod-36. */

export function luhnCheckDigit(partial: string): string {
  let sum = 0;
  // Walk right-to-left over the partial; the future check digit sits at position 0.
  for (let i = 0; i < partial.length; i++) {
    let d = Number(partial.charAt(partial.length - 1 - i));
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isLuhnValid(num: string): boolean {
  if (!/^\d{12,19}$/.test(num)) return false;
  return luhnCheckDigit(num.slice(0, -1)) === num.slice(-1);
}

const VD = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VP = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const VINV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

const vd = (r: number, c: number): number => (VD[r] as number[])[c] as number;
const vp = (r: number, c: number): number => (VP[r] as number[])[c] as number;

export function verhoeffCheckDigit(partial: string): string {
  let c = 0;
  const digits = partial.split('').reverse();
  digits.forEach((ch, i) => {
    c = vd(c, vp((i + 1) % 8, Number(ch)));
  });
  return String(VINV[c]);
}

export function isVerhoeffValid(num: string): boolean {
  if (!/^\d+$/.test(num)) return false;
  let c = 0;
  num
    .split('')
    .reverse()
    .forEach((ch, i) => {
      c = vd(c, vp(i % 8, Number(ch)));
    });
  return c === 0;
}

const GST_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < first14.length; i++) {
    const idx = GST_CHARS.indexOf(first14.charAt(i));
    const product = idx * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GST_CHARS.charAt((36 - (sum % 36)) % 36);
}

export function isGstinValid(gstin: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return false;
  return gstinCheckChar(gstin.slice(0, 14)) === gstin.charAt(14);
}

/** IBAN check digits (ISO 7064 mod 97-10) for a country code and the rest of the account number (BBAN). */
export function ibanCheckDigits(country: string, bban: string): string {
  const rearranged = `${bban}${country}00`;
  const digits = [...rearranged]
    .map((c) => (/[A-Z]/i.test(c) ? String(c.toUpperCase().charCodeAt(0) - 55) : c))
    .join('');
  let rem = 0;
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
  return String(98 - rem).padStart(2, '0');
}

export function isIbanValid(iban: string): boolean {
  const s = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  return ibanCheckDigits(s.slice(0, 2), s.slice(4)) === s.slice(2, 4);
}

/** The last digit of an ISBN-13, from the first twelve digits. */
export function isbn13CheckDigit(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12.charAt(i)) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

export function isIsbn13Valid(isbn: string): boolean {
  const d = isbn.replace(/[-\s]/g, '');
  return /^\d{13}$/.test(d) && isbn13CheckDigit(d.slice(0, 12)) === d.charAt(12);
}
