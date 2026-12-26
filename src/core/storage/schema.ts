import {
  COMMON_EMAIL_DOMAINS,
  DEFAULT_PASSWORD_RULES,
  LOCALE_IDS,
  SAFE_EMAIL_DOMAINS,
  type LocaleId,
  type PasswordRules,
} from '../generators';
import { FIELD_TYPES, isCustomChoice, isCustomId, type FieldChoice, type FieldType, type FillMode } from '../types';

export const SETTINGS_KEY = 'dd:settings';
export const SITES_KEY = 'dd:sites';
export const SCHEMA_VERSION = 1;

export type Theme = 'system' | 'light' | 'dark';
/** Interface language. 'auto' follows the browser's language. */
export type LanguageSetting = 'auto' | 'en' | 'hi';
export type SiteRuleMode = 'blocklist' | 'allowlist';
export type OpenStyle = 'panel' | 'floating';

/** A field type the user defines: what identifies it on a page, and the values to fill. */
export interface CustomField {
  id: string;
  name: string;
  /** Words that, found in a field's label or name, mean "this is that field". */
  keywords: string[];
  values: string[];
  /** In saved order (first that fits), or a random pick each fill. */
  mode: 'mine' | 'randomMine';
}

export const CUSTOM_LIMITS = {
  fields: 30,
  nameLength: 40,
  keywords: 10,
  keywordMin: 2,
  keywordLength: 40,
  values: 50,
  valueLength: 500,
} as const;

/** A named identity: one value per field type. */
export interface Profile {
  id: string;
  name: string;
  values: Partial<Record<FieldType, string>>;
  /** Values recorded from a real fill, keyed by the site and the field they were typed into (see recordedKey). */
  recorded: Record<string, string>;
}

export const RECORDED_LIMITS = { fields: 300, keyLength: 600, valueLength: 2000 } as const;

export interface SiteRules {
  mode: SiteRuleMode;
  blocklist: string[];
  allowlist: string[];
}

export interface Settings {
  version: typeof SCHEMA_VERSION;
  locale: LocaleId;
  emailDomains: string[];
  password: PasswordRules;
  /** Per-type data source. Missing = 'dummy'. */
  modes: Partial<Record<FieldType, FillMode>>;
  /** "My values": several saved values per type. */
  values: Partial<Record<FieldType, string[]>>;
  profiles: Profile[];
  activeProfileId: string | null;
  /** Generate emails as you+name123@your-domain so a real inbox receives the mail. */
  emailAlias: { enabled: boolean; address: string };
  /** The user's own field types ("Employee ID"), each with its keywords and values. */
  customFields: CustomField[];
  siteRules: SiteRules;
  theme: Theme;
  onboarded: boolean;
  /** The one-time "test cards only" warning was acknowledged. */
  cardWarningAck: boolean;
  /** Toolbar icon / shortcut opens a docked side panel (stays open) instead of the popup. */
  keepOpen: boolean;
  /** Where "keep open" opens: the docked side panel, or a floating window the user can drag anywhere. */
  openStyle: OpenStyle;
  /** Floating window: fade while the pointer is on a field row, so the field behind it can be seen. */
  floatingFade: boolean;
  /** Interface language (device-level, not part of an export). */
  language: LanguageSetting;
  /** The extension version whose "what's new" the user has seen. */
  lastSeenVersion: string;
  /** Fills that put something into a field, to time the one-time review prompt. */
  fillCount: number;
  /** The review prompt is shown once; after that it is done. */
  reviewState: 'idle' | 'done';
  /** A field whose type FillWink couldn't detect: fill it with a plausible random value, or leave it skipped. */
  unknownFieldFill: 'random' | 'skip';
}

/** Remembered manual type choices: hostname -> field fingerprint -> type. */
export type SiteMemory = Record<string, Record<string, FieldChoice>>;

export const DEFAULT_SETTINGS: Settings = {
  version: SCHEMA_VERSION,
  locale: 'IN',
  emailDomains: [...SAFE_EMAIL_DOMAINS],
  password: { ...DEFAULT_PASSWORD_RULES },
  modes: {},
  values: {},
  profiles: [],
  activeProfileId: null,
  customFields: [],
  emailAlias: { enabled: false, address: '' },
  siteRules: { mode: 'blocklist', blocklist: [], allowlist: [] },
  theme: 'system',
  onboarded: false,
  cardWarningAck: false,
  keepOpen: false,
  openStyle: 'panel',
  floatingFade: true,
  language: 'auto',
  lastSeenVersion: '',
  fillCount: 0,
  reviewState: 'idle',
  unknownFieldFill: 'random',
};

export const MAX_EMAIL_DOMAINS = 20;

export const EMAIL_DOMAIN_PRESETS = { safe: SAFE_EMAIL_DOMAINS, common: COMMON_EMAIL_DOMAINS };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFieldType = (v: unknown): v is FieldType =>
  typeof v === 'string' && (FIELD_TYPES as readonly string[]).includes(v);
const strings = (v: unknown, max = 200): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length <= 5000).slice(0, max) : [];

/**
 * Lenient normalisation used when loading from storage: unknown or damaged
 * pieces fall back to defaults so the extension never breaks on bad data.
 * (Strict, error-reporting validation for imports lives with import/export.)
 */
export function normalizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (!isObj(raw)) return structuredCopy(d);
  const pw = isObj(raw.password) ? raw.password : {};
  const rules = isObj(raw.siteRules) ? raw.siteRules : {};

  const modes: Settings['modes'] = {};
  if (isObj(raw.modes)) {
    for (const [k, v] of Object.entries(raw.modes)) {
      if (isFieldType(k) && (v === 'dummy' || v === 'mine' || v === 'randomMine')) modes[k] = v;
    }
  }
  const values: Settings['values'] = {};
  if (isObj(raw.values)) {
    for (const [k, v] of Object.entries(raw.values)) if (isFieldType(k)) values[k] = strings(v);
  }
  const profiles: Profile[] = [];
  if (Array.isArray(raw.profiles)) {
    for (const p of raw.profiles.slice(0, 100)) {
      if (!isObj(p) || typeof p.id !== 'string' || typeof p.name !== 'string') continue;
      const pv: Profile['values'] = {};
      if (isObj(p.values)) {
        for (const [k, v] of Object.entries(p.values)) if (isFieldType(k) && typeof v === 'string') pv[k] = v;
      }
      profiles.push({ id: p.id, name: p.name.slice(0, 80), values: pv, recorded: normalizeRecorded(p.recorded) });
    }
  }
  const activeProfileId =
    typeof raw.activeProfileId === 'string' && profiles.some((p) => p.id === raw.activeProfileId)
      ? raw.activeProfileId
      : null;
  const customFields = normalizeCustomFields(raw.customFields);
  const alias = isObj(raw.emailAlias) ? raw.emailAlias : {};
  const emailAlias = {
    enabled: alias.enabled === true,
    address: typeof alias.address === 'string' ? alias.address.trim().slice(0, 254) : '',
  };
  const domains = strings(raw.emailDomains, MAX_EMAIL_DOMAINS).filter((s) =>
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(s),
  );
  const num = (v: unknown, fallback: number, lo: number, hi: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;
  const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

  const password: PasswordRules = {
    length: num(pw.length, d.password.length, 4, 128),
    upper: bool(pw.upper, d.password.upper),
    lower: bool(pw.lower, d.password.lower),
    digits: bool(pw.digits, d.password.digits),
    symbols: bool(pw.symbols, d.password.symbols),
  };
  // At least one character class must stay enabled.
  if (!password.upper && !password.lower && !password.digits && !password.symbols) password.lower = true;

  return {
    version: SCHEMA_VERSION,
    locale: LOCALE_IDS.includes(raw.locale as LocaleId) ? (raw.locale as LocaleId) : d.locale,
    emailDomains: domains.length > 0 ? domains : [...d.emailDomains],
    password,
    modes,
    values,
    profiles,
    activeProfileId,
    customFields,
    emailAlias,
    siteRules: {
      mode: rules.mode === 'allowlist' ? 'allowlist' : 'blocklist',
      blocklist: strings(rules.blocklist, 500).map(normalizeHost),
      allowlist: strings(rules.allowlist, 500).map(normalizeHost),
    },
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
    onboarded: bool(raw.onboarded, false),
    cardWarningAck: bool(raw.cardWarningAck, false),
    keepOpen: bool(raw.keepOpen, false),
    openStyle: raw.openStyle === 'floating' ? 'floating' : 'panel',
    floatingFade: bool(raw.floatingFade, true),
    language: raw.language === 'en' || raw.language === 'hi' ? raw.language : 'auto',
    lastSeenVersion:
      typeof raw.lastSeenVersion === 'string' && /^\d+(\.\d+){0,3}$/.test(raw.lastSeenVersion)
        ? raw.lastSeenVersion
        : '',
    fillCount: num(raw.fillCount, 0, 0, 1_000_000),
    reviewState: raw.reviewState === 'done' ? 'done' : 'idle',
    unknownFieldFill: raw.unknownFieldFill === 'skip' ? 'skip' : 'random',
  };
}

/** A keyword as matched: lower case, single spaces. */
export const cleanKeyword = (k: string): string =>
  k
    .trim()
    // "empId" is matched as the two words it stands for, the way a field's name is.
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\s+/g, ' ');

function normalizeCustomFields(raw: unknown): CustomField[] {
  if (!Array.isArray(raw)) return [];
  const L = CUSTOM_LIMITS;
  const ids = new Set<string>();
  const names = new Set<string>();
  const out: CustomField[] = [];
  for (const f of raw) {
    if (out.length >= L.fields) break;
    if (!isObj(f) || !isCustomId(f.id) || typeof f.name !== 'string') continue;
    const name = f.name.trim().slice(0, L.nameLength);
    if (name === '' || ids.has(f.id) || names.has(name.toLowerCase())) continue;
    ids.add(f.id);
    names.add(name.toLowerCase());
    const keywords = [...new Set(strings(f.keywords, L.keywords).map(cleanKeyword))].filter(
      (k) => k.length >= L.keywordMin && k.length <= L.keywordLength,
    );
    const values = strings(f.values, L.values)
      .map((v) => v.trim())
      .filter((v) => v !== '' && v.length <= L.valueLength);
    out.push({
      id: f.id,
      name,
      keywords,
      values: [...new Set(values)],
      mode: f.mode === 'randomMine' ? 'randomMine' : 'mine',
    });
  }
  return out;
}

/** Local files have no host name. */
const LOCAL_FILE = 'file';
const BOUND_KEY = /^([^|]+)\|([a-z-]+\|[nlpi]:[\s\S]*)$/;

/** The name a site's choices and recordings are kept under. */
export const siteKeyOf = (host: string): string => normalizeHost(host) || LOCAL_FILE;

/** Where a recorded value belongs: the site it was typed on and the field's fingerprint there. */
export const recordedKey = (host: string, fingerprint: string): string => `${siteKeyOf(host)}|${fingerprint}`;

/** The site and field of a recorded value. `host` is null for one saved by a version that didn't note the site. */
export function splitRecordedKey(key: string): { host: string | null; fingerprint: string } {
  const m = BOUND_KEY.exec(key);
  return m ? { host: m[1] as string, fingerprint: m[2] as string } : { host: null, fingerprint: key };
}

/** The values recorded on this site, by field. What was typed on one site is never filled into another. */
export function recordedForSite(
  recorded: Readonly<Record<string, string>> | undefined,
  host: string | null,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (host === null) return out;
  const site = siteKeyOf(host);
  for (const [key, value] of Object.entries(recorded ?? {})) {
    const k = splitRecordedKey(key);
    if (k.host === site) out[k.fingerprint] = value;
  }
  return out;
}

/** Add what was just recorded on a site. The new values come first, so when there are too many the oldest go. */
export function mergeRecorded(
  current: Readonly<Record<string, string>>,
  host: string,
  values: Readonly<Record<string, string>>,
): Record<string, string> {
  const fresh = Object.fromEntries(Object.entries(values).map(([fp, v]) => [recordedKey(host, fp), v]));
  return normalizeRecorded({ ...fresh, ...Object.fromEntries(Object.entries(current).filter(([k]) => !(k in fresh))) });
}

/** A profile's recorded key/value map, lenient like the rest of normalizeSettings. */
export function normalizeRecorded(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(raw)) return out;
  const L = RECORDED_LIMITS;
  for (const [k, v] of Object.entries(raw)) {
    if (Object.keys(out).length >= L.fields) break;
    if (typeof v !== 'string' || v === '' || v.length > L.valueLength || k.length > L.keyLength) continue;
    out[k] = v;
  }
  return out;
}

export function normalizeSites(raw: unknown): SiteMemory {
  const out: SiteMemory = {};
  if (!isObj(raw)) return out;
  for (const [host, fields] of Object.entries(raw)) {
    if (!isObj(fields)) continue;
    const entry: Record<string, FieldChoice> = {};
    for (const [fp, t] of Object.entries(fields)) if (isFieldType(t) || isCustomChoice(t)) entry[fp] = t;
    if (Object.keys(entry).length > 0) out[host] = entry;
  }
  return out;
}

/** "https://WWW.Example.com/x" / "www.example.com" -> "example.com" style host key. */
export function normalizeHost(input: string): string {
  let h = input.trim().toLowerCase();
  try {
    if (h.includes('://')) h = new URL(h).hostname;
  } catch {
    /* keep as typed */
  }
  return h.replace(/^www\./, '').replace(/\/.*$/, '');
}

function structuredCopy<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
