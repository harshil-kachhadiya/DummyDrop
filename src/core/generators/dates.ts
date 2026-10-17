import type { LocaleId } from './locales';

/** How a text field wants a date written, e.g. DD/MM/YYYY. */
export interface DateFormat {
  order: 'DMY' | 'MDY' | 'YMD';
  sep: '/' | '-' | '.';
}

const pad2 = (n: number | string): string => String(n).padStart(2, '0');

export const isRealIsoDate = (iso: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/** Which part comes first when someone types 03/04/2001: day first, except in the US and Canada. */
export const defaultDateOrder = (locale: LocaleId): 'DMY' | 'MDY' =>
  locale === 'US' || locale === 'CA' ? 'MDY' : 'DMY';

/**
 * Reads a date typed by a person: 1994-07-21, 21/07/1994, 21-7-1994 or 21.07.1994. The day-or-month order of
 * the slashed forms follows the country setting. Returns ISO (YYYY-MM-DD) or null.
 */
export function parseDateInput(s: string, locale: LocaleId): string | null {
  const t = s.trim();
  if (isRealIsoDate(t)) return t;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (!m) return null;
  const [a, b, y] = [m[1] as string, m[2] as string, m[3] as string];
  const [day, month] = defaultDateOrder(locale) === 'MDY' ? [b, a] : [a, b];
  const iso = `${y}-${pad2(month)}-${pad2(day)}`;
  return isRealIsoDate(iso) ? iso : null;
}

/** Write an ISO date the way a field wants it. */
export function formatDate(iso: string, fmt: DateFormat): string {
  const [y, m, d] = iso.split('-') as [string, string, string];
  const parts = fmt.order === 'DMY' ? [d, m, y] : fmt.order === 'MDY' ? [m, d, y] : [y, m, d];
  return parts.join(fmt.sep);
}

/** Today (in the user's time zone) as ISO. */
export function localIsoDate(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** The current time (in the user's time zone) as HH:MM. */
export function localTime(now: number): string {
  const d = new Date(now);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const sepOf = (s: string | undefined): DateFormat['sep'] => (s === '-' || s === '.' ? s : '/');

/**
 * Works out the date format a text field expects from what the page says about it: placeholder, label, a hint
 * like "DD/MM/YYYY" or an error message next to it, and the pattern attribute. Returns null when the page
 * does not say.
 */
export function detectDateFormat(hints: readonly (string | undefined)[], pattern?: string): DateFormat | null {
  const text = hints
    .filter((h): h is string => Boolean(h))
    .join(' | ')
    .toLowerCase();
  let m = /\bd{1,2}\s?([/.-])\s?m{1,2}\s?\1\s?y{4}\b/.exec(text);
  if (m) return { order: 'DMY', sep: sepOf(m[1]) };
  m = /\bm{1,2}\s?([/.-])\s?d{1,2}\s?\1\s?y{4}\b/.exec(text);
  if (m) return { order: 'MDY', sep: sepOf(m[1]) };
  m = /\by{4}\s?([/.-])\s?m{1,2}\s?\1\s?d{1,2}\b/.exec(text);
  if (m) return { order: 'YMD', sep: sepOf(m[1]) };
  m = /\bday\s?([/.-])\s?month\s?\1\s?year\b/.exec(text);
  if (m) return { order: 'DMY', sep: sepOf(m[1]) };

  if (pattern) {
    // e.g. ^\d{4}-\d{2}-\d{2}$ or \d{4}\/\d{2}\/\d{2}
    const ymd = /^\^?\\d\{4\}\\?([/.-])\\d\{2\}\\?\1\\d\{2\}/.exec(pattern.replace(/\s/g, ''));
    if (ymd) return { order: 'YMD', sep: sepOf(ymd[1]) };
  }
  return null;
}

/** How a text field wants a time written: 24-hour (14:30) or 12-hour (02:30 PM). */
export interface TimeFormat {
  hour12: boolean;
}

/** Reads a time typed by a person: 14:30, 2:30 pm, 02.30 PM or 14:30:00. Returns HH:MM or null. */
export function parseTimeInput(s: string): string | null {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(s.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = m[3]?.toLowerCase().replace(/\./g, '');
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === 'pm' ? 12 : 0);
  } else if (hour > 23) return null;
  return `${pad2(hour)}:${pad2(minute)}`;
}

/** Write an HH:MM time the way a field wants it. */
export function formatTime(hhmm: string, fmt: TimeFormat): string {
  if (!fmt.hour12) return hhmm;
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return `${pad2(h % 12 === 0 ? 12 : h % 12)}:${pad2(m)} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** Works out whether a text field wants a time, and in which form, from its placeholder, label and hints. */
export function detectTimeFormat(hints: readonly (string | undefined)[]): TimeFormat | null {
  const text = hints
    .filter((h): h is string => Boolean(h))
    .join(' | ')
    .toLowerCase();
  if (/\bh{1,2}\s?:\s?mm\b/.test(text))
    return { hour12: /\b(am|pm)\b|\bhh?\s?:\s?mm\s?a\b|12[- ]?(hour|h)\b/.test(text) };
  if (/\b\d{1,2}:\d{2}\s?(am|pm)\b/.test(text)) return { hour12: true };
  return null;
}
