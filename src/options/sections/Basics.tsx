import { useState } from 'react';
import {
  aliasAddress,
  COMMON_EMAIL_DOMAINS,
  generatePassword,
  LOCALE_IDS,
  LOCALES,
  parseAliasBase,
  Rng,
  SAFE_EMAIL_DOMAINS,
} from '../../core/generators';
import { isValidEmailDomain, MAX_EMAIL_DOMAINS, type OpenStyle, type Settings, type Theme } from '../../core/storage';
import { LANGUAGES, t } from '../../i18n';
import { XIcon } from '../../ui/icons';
import { Card, Chip, Field, Segmented, SelectInput, TextInput } from '../../ui/form';
import { Button, IconButton } from '../../ui/primitives';
import type { SaveFn } from '../types';

const OPEN_STYLES: { value: OpenStyle; label: string }[] = [
  { value: 'panel', label: 'Side panel' },
  { value: 'floating', label: 'Floating window' },
];

const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const UNKNOWN_FIELD_OPTIONS: { value: Settings['unknownFieldFill']; label: string }[] = [
  { value: 'random', label: 'Fill with a random value' },
  { value: 'skip', label: 'Skip it' },
];

export function GeneralCard({ settings, save }: { settings: Settings; save: SaveFn }) {
  return (
    <Card id="general" title="General" description="Where generated data comes from, and how FillWink looks.">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Country / locale" hint="Names, phone numbers, postal codes and addresses follow this country.">
          {(p) => (
            <SelectInput
              {...p}
              value={settings.locale}
              onChange={(e) => {
                const locale = e.target.value as Settings['locale'];
                save((s) => void (s.locale = locale));
              }}
            >
              {LOCALE_IDS.map((id) => (
                <option key={id} value={id}>
                  {t(LOCALES[id].label)}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
        <Field label="Language" hint="The language of FillWink's own screens. Page content is never translated.">
          {(p) => (
            <SelectInput
              {...p}
              value={settings.language}
              onChange={(e) => {
                const language = e.target.value as Settings['language'];
                save((s) => void (s.language = language));
              }}
            >
              <option value="auto">{t('Automatic (browser language)')}</option>
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
        <div>
          <p className="m-0 mb-1 text-[13px] font-medium" id="theme-label">
            {t('Theme')}
          </p>
          <Segmented
            name="theme"
            label="Theme"
            value={settings.theme}
            options={THEMES}
            onChange={(v) => save((s) => void (s.theme = v))}
          />
        </div>
      </div>
      <div className="mt-5">
        <p className="m-0 mb-1.5 text-[13px] font-medium" id="unknown-field-label">
          {t("A field FillWink can't identify")}
        </p>
        <Segmented
          name="unknown-field-fill"
          label="A field FillWink can't identify"
          value={settings.unknownFieldFill}
          options={UNKNOWN_FIELD_OPTIONS}
          onChange={(v) => save((s) => void (s.unknownFieldFill = v))}
        />
        <p className="m-0 mt-1.5 max-w-[520px] text-xs leading-relaxed text-muted">
          {settings.unknownFieldFill === 'random'
            ? t(
                "Fields FillWink couldn't recognise still get filled, with a value sized to fit the field, instead of being left for you to choose a type.",
              )
            : t("Fields FillWink couldn't recognise are left skipped until you choose a type for them.")}
        </p>
      </div>
      <label className="mt-5 flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={settings.keepOpen}
          className="mt-0.5 h-4 w-4 [accent-color:var(--dd-accent)]"
          onChange={(e) => {
            const keepOpen = e.target.checked;
            save((s) => void (s.keepOpen = keepOpen));
          }}
        />
        <span>
          <span className="block text-[13px] font-medium">{t('Keep FillWink open')}</span>
          <span className="block max-w-[560px] text-xs leading-relaxed text-muted">
            {t(
              'The toolbar icon and Alt+Shift+F open a window that stays open while you click around. Turn this off to use the popup, which closes when you click elsewhere.',
            )}
          </span>
        </span>
      </label>
      <div className="ml-7 mt-3">
        <p className="m-0 mb-1.5 text-[13px] font-medium" id="open-style-label">
          {t('Where it opens')}
        </p>
        <Segmented
          name="open-style"
          label="Where FillWink opens when kept open"
          value={settings.openStyle}
          disabled={!settings.keepOpen}
          options={OPEN_STYLES}
          onChange={(v) => save((s) => void (s.openStyle = v))}
        />
        <p className="m-0 mt-1.5 max-w-[520px] text-xs leading-relaxed text-muted">
          {settings.openStyle === 'floating'
            ? t('A small icon appears on the page. Drag it anywhere; click it to open a window you can also drag.')
            : t('A panel docked beside the page. It never covers the form.')}
        </p>
        <label
          className={`mt-3 flex items-start gap-3 ${settings.keepOpen && settings.openStyle === 'floating' ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
        >
          <input
            type="checkbox"
            checked={settings.floatingFade}
            disabled={!settings.keepOpen || settings.openStyle !== 'floating'}
            className="mt-0.5 h-4 w-4 [accent-color:var(--dd-accent)]"
            onChange={(e) => {
              const floatingFade = e.target.checked;
              save((s) => void (s.floatingFade = floatingFade));
            }}
          />
          <span>
            <span className="block text-[13px] font-medium">{t('Fade the window while I point at a field')}</span>
            <span className="block max-w-[520px] text-xs leading-relaxed text-muted">
              {t('Hover a field in the list and the window turns see-through, so you can see the field behind it.')}
            </span>
          </span>
        </label>
      </div>
    </Card>
  );
}

/** "Use my own address with a +alias": generated emails land in a real inbox, so sign-up flows can be finished. */
function AliasSection({ settings, save }: { settings: Settings; save: SaveFn }) {
  const alias = settings.emailAlias;
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? alias.address;
  const parsed = parseAliasBase(shown);
  const error = shown.trim() !== '' && !parsed ? 'Enter a full email address, like you@gmail.com.' : null;
  const preview = parsed ? aliasAddress(shown, 'aarav482') : null;

  return (
    <div className="mt-6 border-t border-line pt-5">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={alias.enabled}
          className="mt-0.5 h-4 w-4 [accent-color:var(--dd-accent)]"
          onChange={(e) => {
            const enabled = e.target.checked;
            save((s) => void (s.emailAlias.enabled = enabled));
          }}
        />
        <span>
          <span className="block text-[13px] font-medium">{t('Use my own email address with a +alias')}</span>
          <span className="block max-w-[560px] text-xs leading-relaxed text-muted">
            {t(
              'Generated emails become you+aarav482@your-domain, which still arrive in your inbox, so you can finish sign-ups that email a verification link or code. Works with Gmail, Outlook, iCloud, Fastmail and Proton; a few websites refuse a “+” and those fields are skipped with a reason.',
            )}
          </span>
        </span>
      </label>
      <div className="ml-7 mt-3 max-w-[420px]">
        <Field label="Your email address" error={error}>
          {(p) => (
            <TextInput
              {...p}
              type="email"
              value={shown}
              disabled={!alias.enabled}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (draft === null) return;
                const address = draft.trim();
                if (address === '' || parseAliasBase(address)) {
                  save((s) => void (s.emailAlias.address = address));
                  setDraft(null);
                }
              }}
              placeholder="you@gmail.com"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        {alias.enabled && alias.address === '' && (
          <p className="m-0 mt-1.5 text-xs text-muted">{t('Enter your address to start using it.')}</p>
        )}
        {preview && (
          <p className="m-0 mt-1.5 text-xs text-muted">
            {t('Example:')} <code>{preview}</code>. {t('The email domains above are not used while this is on.')}
          </p>
        )}
      </div>
    </div>
  );
}

export function EmailCard({ settings, save }: { settings: Settings; save: SaveFn }) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const domains = settings.emailDomains;
  const hasReal = domains.some((d) => !SAFE_EMAIL_DOMAINS.includes(d));

  const add = (): void => {
    const d = draft.trim().toLowerCase().replace(/^@/, '');
    if (!isValidEmailDomain(d)) {
      setError('Enter a domain like example.com (letters, numbers, dots and hyphens).');
      return;
    }
    if (domains.includes(d)) {
      setError('That domain is already in the list.');
      return;
    }
    if (domains.length >= MAX_EMAIL_DOMAINS) {
      setError(`You can have up to ${MAX_EMAIL_DOMAINS} domains. Remove one first.`);
      return;
    }
    save((s) => void s.emailDomains.push(d));
    setDraft('');
    setError(null);
  };

  return (
    <Card
      id="email"
      title="Email domains"
      description="Generated addresses use one of these domains. The defaults are reserved for testing, so no real inbox is ever contacted."
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => save((s) => void (s.emailDomains = [...SAFE_EMAIL_DOMAINS]))}>
          {t('Safe test domains')}
        </Button>
        <Button size="sm" onClick={() => save((s) => void (s.emailDomains = [...COMMON_EMAIL_DOMAINS]))}>
          {t('Common (gmail, outlook)')}
        </Button>
        <Button
          size="sm"
          onClick={() => save((s) => void (s.emailDomains = [...SAFE_EMAIL_DOMAINS, ...COMMON_EMAIL_DOMAINS]))}
        >
          {t('Both')}
        </Button>
      </div>
      <ul className="m-0 mb-3 flex list-none flex-wrap gap-2 p-0" aria-label={t('Email domains in use')}>
        {domains.map((d) => (
          <li
            key={d}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-1 text-[13px]"
          >
            {d}
            <IconButton
              label={t('Remove {name}', { name: d })}
              className="h-6 w-6"
              disabled={domains.length === 1}
              title={domains.length === 1 ? t('Keep at least one domain') : t('Remove {name}', { name: d })}
              onClick={() => save((s) => void (s.emailDomains = s.emailDomains.filter((x) => x !== d)))}
            >
              <XIcon size={12} />
            </IconButton>
          </li>
        ))}
      </ul>
      <form
        className="flex max-w-[420px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Field label="Add a domain" error={error}>
          {(p) => (
            <TextInput
              {...p}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              placeholder="example.net"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        <Button type="submit" className="mt-[22px]">
          {t('Add')}
        </Button>
      </form>
      <AliasSection settings={settings} save={save} />
      {hasReal && (
        <p className="m-0 mt-3 flex items-start gap-2 text-xs text-warn">
          <Chip tone="warn">{t('Heads up')}</Chip>
          <span>
            {t(
              'Real mail providers (like gmail.com) are open to the public: a generated address might belong to a real person.',
            )}
          </span>
        </p>
      )}
    </Card>
  );
}

const CLASSES = [
  { key: 'upper', label: 'Uppercase letters (A–Z)' },
  { key: 'lower', label: 'Lowercase letters (a–z)' },
  { key: 'digits', label: 'Digits (0–9)' },
  { key: 'symbols', label: 'Symbols (!@#$…)' },
] as const;

export function PasswordCard({ settings, save }: { settings: Settings; save: SaveFn }) {
  const rules = settings.password;
  const [draft, setDraft] = useState<string | null>(null);
  const [classError, setClassError] = useState<string | null>(null);
  const shown = draft ?? String(rules.length);
  const n = Number(shown);
  const lengthError =
    draft !== null && (!/^\d+$/.test(draft) || n < 4 || n > 128) ? 'Use a whole number from 4 to 128.' : null;
  const sample = generatePassword(new Rng(7), rules);

  return (
    <Card
      id="password"
      title="Password rules"
      description="Generated passwords are strong by default. If a field's own limits conflict, FillWink shortens to fit while keeping every enabled character type."
    >
      <div className="grid gap-5 sm:grid-cols-[160px_1fr]">
        <Field label="Length" error={lengthError} hint="4 to 128 characters">
          {(p) => (
            <TextInput
              {...p}
              type="number"
              inputMode="numeric"
              min={4}
              max={128}
              value={shown}
              onChange={(e) => {
                setDraft(e.target.value);
                const v = Number(e.target.value);
                if (/^\d+$/.test(e.target.value) && v >= 4 && v <= 128) save((s) => void (s.password.length = v));
              }}
              onBlur={() => setDraft(null)}
            />
          )}
        </Field>
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="mb-1 p-0 text-[13px] font-medium">{t('Character types')}</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {CLASSES.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={rules[c.key]}
                  className="h-4 w-4 [accent-color:var(--dd-accent)]"
                  onChange={(e) => {
                    const on = e.target.checked;
                    const others = CLASSES.filter((x) => x.key !== c.key).some((x) => rules[x.key]);
                    if (!on && !others) {
                      setClassError('Keep at least one character type enabled.');
                      return;
                    }
                    setClassError(null);
                    save((s) => void (s.password[c.key] = on));
                  }}
                />
                {t(c.label)}
              </label>
            ))}
          </div>
          {classError && (
            <p role="alert" className="m-0 mt-1.5 text-xs text-danger">
              {t(classError)}
            </p>
          )}
        </fieldset>
      </div>
      <p className="m-0 mt-4 text-xs text-muted">
        {t('Example:')}{' '}
        <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-ink">{sample}</code>
      </p>
    </Card>
  );
}
