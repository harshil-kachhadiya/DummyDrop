import type { FieldType } from '../types';
import { normalize, type Signals } from './signals';

export type Risk = 'banking' | 'login' | null;

/** Phrases that indicate a real banking sign-in or credential flow. */
const BANKING =
  /\b(net ?banking|internet banking|mobile banking|customer id|cust id|login id|corporate id|mpin|tpin|atm pin|debit card pin|card pin|memorable (word|information)|security (answer|question)|transaction (password|pin)|grid ?(value|card)|profile password|ibanking)\b/;

/**
 * Fields that look like part of a real account sign-in. They are never filled
 * unless the user explicitly ticks them.
 */
export function assessRisk(sig: Signals, type: FieldType): Risk {
  // Only the field's own signals: a page heading must not make unrelated fields look like a sign-in.
  const text = [sig.name, sig.id, sig.label, sig.ariaLabel, sig.placeholder].map(normalize).join(' | ');
  if (BANKING.test(text)) return 'banking';
  const ac = (sig.autocomplete ?? '').toLowerCase();
  if (ac.includes('current-password') || ac.includes('webauthn')) return 'login';
  if (type === 'password' && /\b(current|old|existing)\b/.test(text)) return 'login';
  return null;
}

/** Card details trigger the one-time "test cards only" warning. */
export function isCardType(type: FieldType): boolean {
  return type === 'cardNumber' || type === 'cardExpiry' || type === 'cvv';
}
