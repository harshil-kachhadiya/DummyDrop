import {
  LOCALE_IDS,
  parseAliasBase,
  validateCustomValue,
  type LocaleId,
  type PasswordRules,
  type ValidationContext,
} from '../generators';
import {
  customIdOf,
  FIELD_TYPES,
  isCustomChoice,
  isCustomId,
  type FieldChoice,
  type FieldType,
  type FillMode,
} from '../types';
import {
  cleanKeyword,
  CUSTOM_LIMITS,
  normalizeHost,
  normalizeRecorded,
  normalizeSettings,
  RECORDED_LIMITS,
  SCHEMA_VERSION,
  type CustomField,
  type Profile,
  type Settings,
  type SiteMemory,
  type SiteRules,
  type Theme,
} from './schema';

export const EXPORT_APP = 'FillWink';
/** What backups said before the extension was renamed; they can still be imported. */
const FORMER_EXPORT_APP = 'DummyDrop';
/** Room for the biggest backup FillWink can write: all of the browser's 10 MB of storage, laid out for reading. */
export const MAX_IMPORT_BYTES = 16 * 1024 * 1024;
export const MAX_VALUES_PER_TYPE = 50;
const MAX_ERRORS = 15;

/** Settings that travel in an export (first-run and warning flags stay local). */
/** Device-level choices (first run, warnings, where the UI opens) stay on the device. */
export type ExportedSettings = Omit<
  Settings,
  | 'version'
  | 'onboarded'
  | 'cardWarningAck'
  | 'keepOpen'
  | 'openStyle'
  | 'floatingFade'
  | 'language'
  | 'lastSeenVersion'
  | 'fillCount'
  | 'reviewState'
>;

export interface ExportFile {
  app: typeof EXPORT_APP;
  schemaVersion: number;
  exportedAt: string;
  settings: ExportedSettings;
  sites: SiteMemory;
}

export interface ImportSummary {
  profiles: number;
  customFields: number;
  customValues: number;
  siteChoices: number;
  blockedSites: number;
  allowedSites: number;
}

export interface ParsedImport {
  settings: ExportedSettings;
  sites: SiteMemory;
  summary: ImportSummary;
  /** Things that were adjusted or left out, which don't stop the import. */
  warnings: string[];
}

export type ImportResult = { ok: true; data: ParsedImport } | { ok: false; errors: string[] };

export function buildExport(settings: Settings, sites: SiteMemory, now: Date = new Date()): ExportFile {
  const {
    version: _v,
    onboarded: _o,
    cardWarningAck: _c,
    keepOpen: _k,
    openStyle: _s,
    floatingFade: _f,
    language: _g,
    lastSeenVersion: _l,
    fillCount: _n,
    reviewState: _r,
    ...exported
  } = settings;
  void [_v, _o, _c, _k, _s, _f, _g, _l, _n, _r];
  return {
    app: EXPORT_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    settings: JSON.parse(JSON.stringify(exported)) as ExportedSettings,
    sites: JSON.parse(JSON.stringify(sites)) as SiteMemory,
  };
}

export const serializeExport = (file: ExportFile): string => `${JSON.stringify(file, null, 2)}\n`;

export function exportFileName(now: Date = new Date()): string {
  return `fillwink-backup-${now.toISOString().slice(0, 10)}.json`;
}

/** The longest text a saved value may have. */
const MAX_VALUE_LENGTH = 5000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFieldType = (v: string): v is FieldType => (FIELD_TYPES as readonly string[]).includes(v);
const HOST_RE = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*$/;
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

export const isValidHost = (h: string): boolean => HOST_RE.test(h);
export const isValidEmailDomain = (d: string): boolean => DOMAIN_RE.test(d);

/**
 * Strictly validate an export file. Unlike loading from storage (which
 * silently repairs), an import must tell the user exactly what is wrong.
 */
export function parseImport(text: string, now: number = Date.now()): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) {
    return { ok: false, errors: ['This file is too large to be a FillWink backup (limit 2 MB).'] };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["This file isn't valid JSON. Choose a backup exported from FillWink."] };
  }
  if (!isObj(raw) || (raw.app !== EXPORT_APP && raw.app !== FORMER_EXPORT_APP)) {
    return { ok: false, errors: [`This isn't a FillWink backup (it is missing "app": "${EXPORT_APP}").`] };
  }
  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, errors: ['The backup has no valid "schemaVersion".'] };
  }
  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `This backup was made by a newer version of FillWink (format ${version}). Update the extension, then import again.`,
      ],
    };
  }
  if (!isObj(raw.settings)) return { ok: false, errors: ['The backup has no "settings" section.'] };

  const errors: string[] = [];
  const err = (msg: string): void => {
    if (errors.length < MAX_ERRORS) errors.push(msg);
    else if (errors.length === MAX_ERRORS) errors.push('…and more problems. Fix these first.');
  };
  const s = raw.settings;
  // Values saved under another country or password setting no longer pass today's rules, but they are still the
  // person's own: they are kept, like the settings page keeps them.
  let oddValues = 0;
  let lostChoices = 0;
  const warnings: string[] = [];

  // locale
  let locale: LocaleId = 'IN';
  if (LOCALE_IDS.includes(s.locale as LocaleId)) locale = s.locale as LocaleId;
  else err(`settings.locale: "${String(s.locale)}" is not supported. Use one of ${LOCALE_IDS.join(', ')}.`);

  // email domains
  const emailDomains: string[] = [];
  if (!Array.isArray(s.emailDomains) || s.emailDomains.length === 0) {
    err('settings.emailDomains: provide at least one domain, such as "example.com".');
  } else {
    s.emailDomains.forEach((d, i) => {
      if (typeof d === 'string' && isValidEmailDomain(d)) emailDomains.push(d.toLowerCase());
      else err(`settings.emailDomains[${i}]: "${String(d)}" is not a valid domain.`);
    });
  }

  // password rules
  const pw = isObj(s.password) ? s.password : null;
  const password: PasswordRules = { length: 14, upper: true, lower: true, digits: true, symbols: true };
  if (!pw) err('settings.password: missing password rules.');
  else {
    if (typeof pw.length === 'number' && Number.isInteger(pw.length) && pw.length >= 4 && pw.length <= 128) {
      password.length = pw.length;
    } else err('settings.password.length: use a whole number from 4 to 128.');
    for (const k of ['upper', 'lower', 'digits', 'symbols'] as const) {
      if (typeof pw[k] === 'boolean') password[k] = pw[k] as boolean;
      else err(`settings.password.${k}: must be true or false.`);
    }
    if (!password.upper && !password.lower && !password.digits && !password.symbols) {
      err('settings.password: enable at least one character type.');
    }
  }

  const ctx: ValidationContext = { locale, password, now };

  // modes
  const modes: Partial<Record<FieldType, FillMode>> = {};
  if (s.modes !== undefined) {
    if (!isObj(s.modes)) err('settings.modes: must be an object.');
    else {
      for (const [k, v] of Object.entries(s.modes)) {
        if (!isFieldType(k)) err(`settings.modes.${k}: unknown field type.`);
        else if (v === 'dummy' || v === 'mine' || v === 'randomMine') modes[k] = v;
        else err(`settings.modes.${k}: use "dummy", "mine" or "randomMine".`);
      }
    }
  }

  // custom values (same rules as typing them in)
  const values: Partial<Record<FieldType, string[]>> = {};
  if (s.values !== undefined) {
    if (!isObj(s.values)) err('settings.values: must be an object.');
    else {
      for (const [k, list] of Object.entries(s.values)) {
        if (!isFieldType(k)) {
          err(`settings.values.${k}: unknown field type.`);
          continue;
        }
        if (!Array.isArray(list)) {
          err(`settings.values.${k}: must be a list of values.`);
          continue;
        }
        if (list.length > MAX_VALUES_PER_TYPE)
          err(`settings.values.${k}: at most ${MAX_VALUES_PER_TYPE} values per type.`);
        const kept: string[] = [];
        list.slice(0, MAX_VALUES_PER_TYPE).forEach((v, i) => {
          if (typeof v !== 'string') return err(`settings.values.${k}[${i}]: must be text.`);
          const r = validateCustomValue(k, v, ctx);
          if (v.trim() === '') return;
          if (v.length > MAX_VALUE_LENGTH) return err(`settings.values.${k}[${i}] "${shorten(v)}": too long.`);
          if (!r.valid) {
            if (!onceValid(k, v, ctx)) return err(`settings.values.${k}[${i}] "${shorten(v)}": ${r.message}`);
            oddValues++;
          }
          if (!kept.includes(v.trim())) kept.push(v.trim());
        });
        if (kept.length > 0) values[k] = kept;
      }
    }
  }

  // profiles
  const profiles: Profile[] = [];
  if (s.profiles !== undefined) {
    if (!Array.isArray(s.profiles)) err('settings.profiles: must be a list.');
    else {
      const ids = new Set<string>();
      const names = new Set<string>();
      s.profiles.forEach((p, i) => {
        const at = `settings.profiles[${i}]`;
        if (!isObj(p)) return err(`${at}: must be an object.`);
        const id = typeof p.id === 'string' ? p.id.trim() : '';
        const name = typeof p.name === 'string' ? p.name.trim() : '';
        if (!id) return err(`${at}.id: missing.`);
        if (ids.has(id)) return err(`${at}.id: "${id}" is used twice.`);
        if (!name || name.length > 80) return err(`${at}.name: use 1 to 80 characters.`);
        ids.add(id);
        const own = uniqueProfileName(name, names);
        names.add(own.toLowerCase());
        const pv: Profile['values'] = {};
        if (p.values !== undefined && !isObj(p.values)) return err(`${at}.values: must be an object.`);
        for (const [k, v] of Object.entries(isObj(p.values) ? p.values : {})) {
          if (!isFieldType(k)) {
            err(`${at}.values.${k}: unknown field type.`);
          } else if (typeof v !== 'string') {
            err(`${at}.values.${k}: must be text.`);
          } else if (v.trim() !== '') {
            const r = validateCustomValue(k, v, ctx);
            if (v.length > MAX_VALUE_LENGTH) err(`${at} "${name}" ${k} "${shorten(v)}": too long.`);
            else {
              if (r.valid || onceValid(k, v, ctx)) pv[k] = v.trim();
              else err(`${at} "${name}" ${k} "${shorten(v)}": ${r.message}`);
              if (!r.valid) oddValues++;
            }
          }
        }
        if (p.recorded !== undefined && !isObj(p.recorded)) err(`${at}.recorded: must be an object.`);
        const recorded = normalizeRecorded(isObj(p.recorded) ? p.recorded : undefined);
        if (isObj(p.recorded) && Object.keys(p.recorded).length > RECORDED_LIMITS.fields) {
          err(`${at}.recorded: at most ${RECORDED_LIMITS.fields} recorded values.`);
        }
        profiles.push({ id, name: own, values: pv, recorded });
      });
    }
  }
  let activeProfileId: string | null = null;
  if (s.activeProfileId !== undefined && s.activeProfileId !== null) {
    if (typeof s.activeProfileId === 'string' && profiles.some((p) => p.id === s.activeProfileId)) {
      activeProfileId = s.activeProfileId;
    } else err('settings.activeProfileId: does not match any profile.');
  }

  // your own fields
  const customFields: CustomField[] = [];
  if (s.customFields !== undefined) {
    if (!Array.isArray(s.customFields)) err('settings.customFields: must be a list.');
    else {
      const L = CUSTOM_LIMITS;
      if (s.customFields.length > L.fields) err(`settings.customFields: at most ${L.fields} fields.`);
      const ids = new Set<string>();
      const names = new Set<string>();
      s.customFields.slice(0, L.fields).forEach((f, i) => {
        const at = `settings.customFields[${i}]`;
        if (!isObj(f)) return err(`${at}: must be an object.`);
        if (!isCustomId(f.id)) return err(`${at}.id: use 1 to 40 letters, numbers, "-" or "_".`);
        if (ids.has(f.id)) return err(`${at}.id: "${f.id}" is used twice.`);
        const name = typeof f.name === 'string' ? f.name.trim() : '';
        if (!name || name.length > L.nameLength) return err(`${at}.name: use 1 to ${L.nameLength} characters.`);
        if (names.has(name.toLowerCase())) return err(`${at}.name: "${name}" is used by another field.`);
        ids.add(f.id);
        names.add(name.toLowerCase());

        const keywords: string[] = [];
        if (f.keywords !== undefined && !Array.isArray(f.keywords)) err(`${at}.keywords: must be a list.`);
        else {
          if ((f.keywords ?? []).length > L.keywords) err(`${at}.keywords: at most ${L.keywords}.`);
          (f.keywords ?? []).slice(0, L.keywords).forEach((k: unknown, j: number) => {
            const kw = typeof k === 'string' ? cleanKeyword(k) : '';
            if (kw.length < L.keywordMin || kw.length > L.keywordLength) {
              err(`${at}.keywords[${j}]: use ${L.keywordMin} to ${L.keywordLength} characters.`);
            } else if (!keywords.includes(kw)) keywords.push(kw);
          });
        }

        const values: string[] = [];
        if (f.values !== undefined && !Array.isArray(f.values)) err(`${at}.values: must be a list.`);
        else {
          if ((f.values ?? []).length > L.values) err(`${at}.values: at most ${L.values} values.`);
          (f.values ?? []).slice(0, L.values).forEach((v: unknown, j: number) => {
            const text = typeof v === 'string' ? v.trim() : '';
            if (text === '' || text.length > L.valueLength) {
              err(`${at}.values[${j}]: use 1 to ${L.valueLength} characters.`);
            } else if (!values.includes(text)) values.push(text);
          });
        }
        if (f.mode !== undefined && f.mode !== 'mine' && f.mode !== 'randomMine') {
          err(`${at}.mode: use "mine" or "randomMine".`);
        }
        customFields.push({
          id: f.id,
          name,
          keywords,
          values,
          mode: f.mode === 'randomMine' ? 'randomMine' : 'mine',
        });
      });
    }
  }

  // your own email address (for +alias)
  const emailAlias = { enabled: false, address: '' };
  if (s.emailAlias !== undefined) {
    if (!isObj(s.emailAlias)) err('settings.emailAlias: must be an object.');
    else {
      const a = s.emailAlias;
      if (a.enabled !== undefined && typeof a.enabled !== 'boolean')
        err('settings.emailAlias.enabled: must be true or false.');
      const address = typeof a.address === 'string' ? a.address.trim() : '';
      if (a.address !== undefined && typeof a.address !== 'string') err('settings.emailAlias.address: must be text.');
      else if (address !== '' && !parseAliasBase(address)) {
        warnings.push('Your email address in the backup is not complete, so it was left out.');
      } else {
        emailAlias.enabled = a.enabled === true;
        emailAlias.address = address;
      }
    }
  }

  // site rules
  const siteRules: SiteRules = { mode: 'blocklist', blocklist: [], allowlist: [] };
  if (s.siteRules !== undefined) {
    if (!isObj(s.siteRules)) err('settings.siteRules: must be an object.');
    else {
      const r = s.siteRules;
      if (r.mode === 'blocklist' || r.mode === 'allowlist') siteRules.mode = r.mode;
      else err('settings.siteRules.mode: use "blocklist" or "allowlist".');
      for (const key of ['blocklist', 'allowlist'] as const) {
        const list = r[key];
        if (list === undefined) continue;
        if (!Array.isArray(list)) {
          err(`settings.siteRules.${key}: must be a list of sites.`);
          continue;
        }
        list.forEach((h, i) => {
          const host = typeof h === 'string' ? normalizeHost(h) : '';
          if (host && isValidHost(host)) {
            if (!siteRules[key].includes(host)) siteRules[key].push(host);
          } else err(`settings.siteRules.${key}[${i}]: "${String(h)}" is not a valid site.`);
        });
      }
    }
  }

  // theme
  let theme: Theme = 'system';
  if (s.theme !== undefined) {
    if (s.theme === 'system' || s.theme === 'light' || s.theme === 'dark') theme = s.theme;
    else err('settings.theme: use "system", "light" or "dark".');
  }

  // a field FillWink can't identify
  let unknownFieldFill: Settings['unknownFieldFill'] = 'random';
  if (s.unknownFieldFill !== undefined) {
    if (s.unknownFieldFill === 'random' || s.unknownFieldFill === 'skip') unknownFieldFill = s.unknownFieldFill;
    else err('settings.unknownFieldFill: use "random" or "skip".');
  }

  // remembered type choices
  const sites: SiteMemory = {};
  if (raw.sites !== undefined) {
    if (!isObj(raw.sites)) err('sites: must be an object.');
    else {
      for (const [host, fields] of Object.entries(raw.sites)) {
        if (!isObj(fields)) {
          err(`sites.${host}: must be an object.`);
          continue;
        }
        const entry: Record<string, FieldChoice> = {};
        for (const [fp, t] of Object.entries(fields)) {
          if (typeof t === 'string' && isFieldType(t)) entry[fp] = t;
          else if (isCustomChoice(t) && customFields.some((c) => c.id === customIdOf(t))) entry[fp] = t;
          else if (isCustomChoice(t)) lostChoices++;
          else err(`sites.${host}["${fp}"]: "${String(t)}" is not a field type or one of your own fields.`);
        }
        if (Object.keys(entry).length > 0) sites[normalizeHost(host)] = entry;
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  if (oddValues > 0) {
    warnings.push(
      oddValues === 1
        ? "1 value doesn't match the backup's country or password settings. It is kept as it is."
        : `${oddValues} values don't match the backup's country or password settings. They are kept as they are.`,
    );
  }
  if (lostChoices > 0) {
    warnings.push(
      lostChoices === 1
        ? '1 type choice belongs to a field you have deleted, so it was left out.'
        : `${lostChoices} type choices belong to fields you have deleted, so they were left out.`,
    );
  }

  const settings: ExportedSettings = {
    locale,
    emailDomains,
    password,
    modes,
    values,
    profiles,
    activeProfileId,
    customFields,
    emailAlias,
    siteRules,
    unknownFieldFill,
    theme,
  };
  return {
    ok: true,
    data: {
      settings,
      sites,
      warnings,
      summary: {
        profiles: profiles.length,
        customFields: customFields.length,
        customValues: Object.values(values).reduce((n, l) => n + (l?.length ?? 0), 0),
        siteChoices: Object.values(sites).reduce((n, e) => n + Object.keys(e).length, 0),
        blockedSites: siteRules.blocklist.length,
        allowedSites: siteRules.allowlist.length,
      },
    },
  };
}

/** Would this value have been accepted when it was saved: under another country, password rule or date? */
function onceValid(type: FieldType, value: string, ctx: ValidationContext): boolean {
  const anyPassword = { length: 4, upper: false, lower: false, digits: false, symbols: false };
  return [ctx.now, Date.UTC(2020, 0, 1)].some((now) =>
    LOCALE_IDS.some((locale) => validateCustomValue(type, value, { locale, password: anyPassword, now }).valid),
  );
}

/** `name`, or the first free "name (2)", "name (3)"..., never longer than a profile name may be. */
export function uniqueProfileName(base: string, taken: ReadonlySet<string>): string {
  if (base.length <= 80 && !taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const name = `${base.slice(0, 80 - 7).trimEnd()} (${n})`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

function shorten(v: string): string {
  return v.length > 24 ? `${v.slice(0, 24)}…` : v;
}

export type ImportMode = 'replace' | 'merge';

/**
 * Combine an import with what is stored.
 * - replace: the file wins everywhere (first-run/warning flags stay as they are).
 * - merge: current settings win; the file only adds values, profiles, rules and type choices.
 */
export function applyImport(
  current: Settings,
  currentSites: SiteMemory,
  imported: ParsedImport,
  mode: ImportMode,
  newId: () => string = () => crypto.randomUUID(),
): { settings: Settings; sites: SiteMemory } {
  // Device-level flags are never overwritten by a backup.
  const flags = {
    onboarded: true,
    cardWarningAck: current.cardWarningAck,
    keepOpen: current.keepOpen,
    openStyle: current.openStyle,
    floatingFade: current.floatingFade,
    language: current.language,
    lastSeenVersion: current.lastSeenVersion,
    fillCount: current.fillCount,
    reviewState: current.reviewState,
  };
  if (mode === 'replace') {
    return {
      settings: normalizeSettings({ ...imported.settings, version: SCHEMA_VERSION, ...flags }),
      sites: imported.sites,
    };
  }

  const merged: Settings = JSON.parse(JSON.stringify(current)) as Settings;
  for (const [k, list] of Object.entries(imported.settings.values) as [FieldType, string[]][]) {
    const have = merged.values[k] ?? [];
    merged.values[k] = [...have, ...list.filter((v) => !have.includes(v))].slice(0, MAX_VALUES_PER_TYPE);
  }
  for (const [k, m] of Object.entries(imported.settings.modes) as [FieldType, FillMode][]) {
    if (merged.modes[k] === undefined) merged.modes[k] = m;
  }
  const usedIds = new Set(merged.profiles.map((p) => p.id));
  const usedNames = new Set(merged.profiles.map((p) => p.name.toLowerCase()));
  for (const p of imported.settings.profiles) {
    const name = uniqueProfileName(p.name, usedNames);
    const id = usedIds.has(p.id) ? newId() : p.id;
    usedIds.add(id);
    usedNames.add(name.toLowerCase());
    merged.profiles.push({ id, name, values: { ...p.values }, recorded: { ...p.recorded } });
  }
  // Your own fields: one with the same name gains the file's keywords and values; the rest are added.
  const idMap = new Map<string, string>();
  const usedFieldIds = new Set(merged.customFields.map((c) => c.id));
  for (const c of imported.settings.customFields) {
    const same = merged.customFields.find((m) => m.name.toLowerCase() === c.name.toLowerCase());
    if (same) {
      idMap.set(c.id, same.id);
      same.keywords = [...same.keywords, ...c.keywords.filter((k) => !same.keywords.includes(k))].slice(
        0,
        CUSTOM_LIMITS.keywords,
      );
      same.values = [...same.values, ...c.values.filter((v) => !same.values.includes(v))].slice(0, MAX_VALUES_PER_TYPE);
    } else if (merged.customFields.length < CUSTOM_LIMITS.fields) {
      const id = usedFieldIds.has(c.id) ? newId().slice(0, 8) : c.id;
      usedFieldIds.add(id);
      idMap.set(c.id, id);
      merged.customFields.push({ ...c, id, keywords: [...c.keywords], values: [...c.values] });
    }
  }
  // Your own email address: kept if you already set one.
  if (merged.emailAlias.address === '' && imported.settings.emailAlias.address !== '') {
    merged.emailAlias = { ...imported.settings.emailAlias };
  }
  for (const key of ['blocklist', 'allowlist'] as const) {
    for (const h of imported.settings.siteRules[key])
      if (!merged.siteRules[key].includes(h)) merged.siteRules[key].push(h);
  }
  const sites: SiteMemory = JSON.parse(JSON.stringify(currentSites)) as SiteMemory;
  for (const [host, entry] of Object.entries(imported.sites)) {
    const mapped: Record<string, FieldChoice> = {};
    for (const [fp, t] of Object.entries(entry)) {
      if (!isCustomChoice(t)) mapped[fp] = t;
      else {
        const id = idMap.get(customIdOf(t));
        if (id) mapped[fp] = `custom:${id}`;
      }
    }
    sites[host] = { ...mapped, ...(sites[host] ?? {}) };
  }
  return { settings: normalizeSettings(merged), sites };
}
