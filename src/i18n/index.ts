import { useEffect } from 'react';
import { hi } from './hi';

/**
 * A small translation layer. Source text is English and doubles as the key: `t('Fill selected')`.
 * A language that has no entry for a string simply shows the English, so nothing can ever be blank.
 * `{name}` placeholders are filled from the values passed in.
 */
export type Language = 'en' | 'hi';
export type LanguageSetting = 'auto' | Language;

export const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी (Hindi)' },
];

const DICTIONARIES: Record<Language, Record<string, string>> = { en: {}, hi };

let current: Language = 'en';

/** The language "auto" resolves to: the browser's, if we have a translation for it. */
export function resolveLanguage(setting: LanguageSetting | undefined, browser?: string): Language {
  if (setting === 'en' || setting === 'hi') return setting;
  const nav = browser ?? (typeof navigator !== 'undefined' ? navigator.language : 'en');
  return nav.toLowerCase().startsWith('hi') ? 'hi' : 'en';
}

export function setLanguage(lang: Language): void {
  current = lang;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

export function getLanguage(): Language {
  return current;
}

export type TValues = Record<string, string | number>;

/** Entries whose key contains {name} placeholders, compiled once, for text that was built before it reached the screen. */
const patternCache = new Map<Language, { re: RegExp; names: string[]; to: string }[]>();
function patternsFor(lang: Language): { re: RegExp; names: string[]; to: string }[] {
  let list = patternCache.get(lang);
  if (!list) {
    list = Object.entries(DICTIONARIES[lang])
      // Only sentences with enough fixed wording are matched this way, so a short user-typed name can never be mistaken for one.
      .filter(([k]) => /\{\w+\}/.test(k) && k.replace(/\{\w+\}/g, '').trim().length >= 8)
      .map(([k, to]) => {
        const names: string[] = [];
        const src = k
          .split(/(\{\w+\})/)
          .map((part) => {
            const m = /^\{(\w+)\}$/.exec(part);
            if (!m) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            names.push(m[1]!);
            return '(.+?)';
          })
          .join('');
        return { re: new RegExp(`^${src}$`, 's'), names, to };
      });
    patternCache.set(lang, list);
  }
  return list;
}

/** Translate a sentence that was already assembled in English, e.g. "Filled 3 of 5": matched against {placeholder} entries. */
function viaPattern(lang: Language, text: string): string | null {
  for (const { re, names, to } of patternsFor(lang)) {
    const m = re.exec(text);
    if (!m) continue;
    const found: TValues = {};
    names.forEach((n, i) => {
      const raw = m[i + 1] ?? '';
      // A captured piece may itself be known text (a reason, a field name in lower case).
      const dict = DICTIONARIES[lang];
      found[n] = dict[raw] ?? dict[raw.charAt(0).toUpperCase() + raw.slice(1)] ?? viaPattern(lang, raw) ?? raw;
    });
    return to.replace(/\{(\w+)\}/g, (x, k: string) => String(found[k] ?? x));
  }
  return null;
}

export function translate(lang: Language, text: string, values?: TValues): string {
  const out = DICTIONARIES[lang][text] ?? (values ? null : viaPattern(lang, text)) ?? text;
  return values ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m)) : out;
}

export function t(text: string, values?: TValues): string {
  return translate(current, text, values);
}

/**
 * Call once at the top of each screen with the saved setting. It switches the language before the
 * children render, so every `t()` below it is already in the right language.
 */
export function useLanguage(setting: LanguageSetting | undefined): Language {
  const lang = resolveLanguage(setting);
  if (lang !== current) setLanguage(lang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return lang;
}
