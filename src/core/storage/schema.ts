import {
  COMMON_EMAIL_DOMAINS,
  DEFAULT_PASSWORD_RULES,
  LOCALE_IDS,
  SAFE_EMAIL_DOMAINS,
  type LocaleId,
  type PasswordRules,
} from '../generators';
import { FIELD_TYPES, type FieldType, type FillMode } from '../types';

export const SETTINGS_KEY = 'dd:settings';
export const SITES_KEY = 'dd:sites';
export const SCHEMA_VERSION = 1;

export type Theme = 'system' | 'light' | 'dark';
export type SiteRuleMode = 'blocklist' | 'allowlist';
export type OpenStyle = 'panel' | 'floating';

/** A named identity: one value per field type. */
export interface Profile {
  id: string;
  name: string;
  values: Partial<Record<FieldType, string>>;
}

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
}

/** Remembered manual type choices: hostname -> field fingerprint -> type. */
export type SiteMemory = Record<string, Record<string, FieldType>>;

export const DEFAULT_SETTINGS: Settings = {
  version: SCHEMA_VERSION,
  locale: 'IN',
  emailDomains: [...SAFE_EMAIL_DOMAINS],
  password: { ...DEFAULT_PASSWORD_RULES },
  modes: {},
  values: {},
  profiles: [],
  activeProfileId: null,
  siteRules: { mode: 'blocklist', blocklist: [], allowlist: [] },
  theme: 'system',
  onboarded: false,
  cardWarningAck: false,
  keepOpen: false,
  openStyle: 'panel',
  floatingFade: true,
};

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
      profiles.push({ id: p.id, name: p.name.slice(0, 80), values: pv });
    }
  }
  const activeProfileId =
    typeof raw.activeProfileId === 'string' && profiles.some((p) => p.id === raw.activeProfileId)
      ? raw.activeProfileId
      : null;
  const domains = strings(raw.emailDomains, 20).filter((s) =>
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
  };
}

export function normalizeSites(raw: unknown): SiteMemory {
  const out: SiteMemory = {};
  if (!isObj(raw)) return out;
  for (const [host, fields] of Object.entries(raw)) {
    if (!isObj(fields)) continue;
    const entry: Record<string, FieldType> = {};
    for (const [fp, t] of Object.entries(fields)) if (isFieldType(t)) entry[fp] = t;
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
