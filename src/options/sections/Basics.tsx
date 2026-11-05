import { useState } from 'react';
import {
  COMMON_EMAIL_DOMAINS,
  generatePassword,
  LOCALE_IDS,
  LOCALES,
  Rng,
  SAFE_EMAIL_DOMAINS,
} from '../../core/generators';
import { isValidEmailDomain, type OpenStyle, type Settings, type Theme } from '../../core/storage';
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
    <Card id="general" title="General" description="Where generated data comes from, and how DummyDrop looks.">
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
                  {LOCALES[id].label}
                </option>
              ))}
            </SelectInput>
          )}
        </Field>
        <div>
          <p className="m-0 mb-1 text-[13px] font-medium" id="theme-label">
            Theme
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
          A field DummyDrop can't identify
        </p>
        <Segmented
          name="unknown-field-fill"
          label="A field DummyDrop can't identify"
          value={settings.unknownFieldFill}
          options={UNKNOWN_FIELD_OPTIONS}
          onChange={(v) => save((s) => void (s.unknownFieldFill = v))}
        />
        <p className="m-0 mt-1.5 max-w-[520px] text-xs leading-relaxed text-muted">
          {settings.unknownFieldFill === 'random'
            ? "Fields DummyDrop couldn't recognise still get filled, with a value sized to fit the field, instead of being left for you to choose a type."
            : "Fields DummyDrop couldn't recognise are left skipped until you choose a type for them."}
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
          <span className="block text-[13px] font-medium">Keep DummyDrop open</span>
          <span className="block max-w-[560px] text-xs leading-relaxed text-muted">
            The toolbar icon and Alt+Shift+F open a window that stays open while you click around. Turn this off to use
            the popup, which closes when you click elsewhere.
          </span>
        </span>
      </label>
      <div className="ml-7 mt-3">
        <p className="m-0 mb-1.5 text-[13px] font-medium" id="open-style-label">
          Where it opens
        </p>
        <Segmented
          name="open-style"
          label="Where DummyDrop opens when kept open"
          value={settings.openStyle}
          disabled={!settings.keepOpen}
          options={OPEN_STYLES}
          onChange={(v) => save((s) => void (s.openStyle = v))}
        />
        <p className="m-0 mt-1.5 max-w-[520px] text-xs leading-relaxed text-muted">
          {settings.openStyle === 'floating'
            ? 'A small icon appears on the page. Drag it anywhere; click it to open a window you can also drag.'
            : 'A panel docked beside the page. It never covers the form.'}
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
            <span className="block text-[13px] font-medium">Fade the window while I point at a field</span>
            <span className="block max-w-[520px] text-xs leading-relaxed text-muted">
              Hover a field in the list and the window turns see-through, so you can see the field behind it.
            </span>
          </span>
        </label>
      </div>
    </Card>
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
          Safe test domains
        </Button>
        <Button size="sm" onClick={() => save((s) => void (s.emailDomains = [...COMMON_EMAIL_DOMAINS]))}>
          Common (gmail, outlook)
        </Button>
        <Button
          size="sm"
          onClick={() => save((s) => void (s.emailDomains = [...SAFE_EMAIL_DOMAINS, ...COMMON_EMAIL_DOMAINS]))}
        >
          Both
        </Button>
      </div>
      <ul className="m-0 mb-3 flex list-none flex-wrap gap-2 p-0" aria-label="Email domains in use">
        {domains.map((d) => (
          <li
            key={d}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-1 text-[13px]"
          >
            {d}
            <IconButton
              label={`Remove ${d}`}
              className="h-6 w-6"
              disabled={domains.length === 1}
              title={domains.length === 1 ? 'Keep at least one domain' : `Remove ${d}`}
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
          Add
        </Button>
      </form>
      {hasReal && (
        <p className="m-0 mt-3 flex items-start gap-2 text-xs text-warn">
          <Chip tone="warn">Heads up</Chip>
          <span>
            Real mail providers (like gmail.com) are open to the public: a generated address might belong to a real
            person.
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
      description="Generated passwords are strong by default. If a field's own limits conflict, DummyDrop shortens to fit while keeping every enabled character type."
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
          <legend className="mb-1 p-0 text-[13px] font-medium">Character types</legend>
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
                {c.label}
              </label>
            ))}
          </div>
          {classError && (
            <p role="alert" className="m-0 mt-1.5 text-xs text-danger">
              {classError}
            </p>
          )}
        </fieldset>
      </div>
      <p className="m-0 mt-4 text-xs text-muted">
        Example: <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-ink">{sample}</code>
      </p>
    </Card>
  );
}
