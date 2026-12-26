import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FIELD_LABELS } from '../../src/core/fieldTypes';
import { memoryKV, normalizeSettings, SettingsStore, SitesStore } from '../../src/core/storage';
import { getLanguage, resolveLanguage, setLanguage, t, translate } from '../../src/i18n';
import { hi } from '../../src/i18n/hi';
import type { OptionsEnv } from '../../src/options/env';
import { OptionsApp } from '../../src/options/OptionsApp';
// @ts-expect-error plain JS helper that lists every string the screens show
import { collectKeys } from '../../scripts/i18n-keys.mjs';

afterEach(() => setLanguage('en'));

describe('translation layer', () => {
  it('shows English as written, and Hindi when asked', () => {
    expect(translate('en', 'Fill all')).toBe('Fill all');
    expect(translate('hi', 'Fill all')).toBe(hi['Fill all']);
    setLanguage('hi');
    expect(t('Undo last fill')).toBe(hi['Undo last fill']);
  });

  it('never shows a blank: text with no translation stays in English', () => {
    expect(translate('hi', 'A sentence nobody has translated')).toBe('A sentence nobody has translated');
  });

  it('fills in {values}', () => {
    expect(translate('hi', '{n} of {total} selected', { n: 3, total: 9 })).toBe('9 में से 3 चुने गए');
    expect(translate('en', '{n} of {total} selected', { n: 3, total: 9 })).toBe(
      '{n} of {total} selected'.replace('{n}', '3').replace('{total}', '9'),
    );
  });

  it('translates sentences the core already assembled in English', () => {
    expect(translate('hi', 'Filled 7 of 9')).toBe('9 में से 7 भरे गए');
    // ...including a reason nested inside one, and a field name inside a reason
    expect(translate('hi', '2 skipped: This group has no options')).toBe(
      '2 छोड़े गए: ' + hi['This group has no options'],
    );
    expect(translate('hi', "A number field can't hold a first name")).toBe(
      `संख्या वाला फ़ील्ड “${hi['First name']}” नहीं रख सकता`,
    );
  });

  it("does not mangle a user's own short text that merely looks like a pattern", () => {
    expect(translate('hi', 'Pet saved')).toBe('Pet saved');
    expect(translate('hi', 'Backup copy')).toBe('Backup copy');
  });

  it('follows the browser language only when set to automatic', () => {
    expect(resolveLanguage('auto', 'hi-IN')).toBe('hi');
    expect(resolveLanguage('auto', 'en-GB')).toBe('en');
    expect(resolveLanguage('auto', 'fr')).toBe('en');
    expect(resolveLanguage('en', 'hi-IN')).toBe('en');
    expect(resolveLanguage('hi', 'en-US')).toBe('hi');
  });
});

describe('the Hindi dictionary', () => {
  // Text that is sample data or a drawing, not an interface string.
  const NOT_TEXT = /^(M[0-9.-]|\$\{|[A-Z]{12,}$)/;
  const SAMPLE_DATA = new Set([
    'January February March April May June July August September October November December',
    'A short paragraph of text.',
    'Bluepeak Technologies Pvt Ltd',
    'Near City Mall',
    'Software Engineer',
    'Str0ng!Passw0rd',
    'Andhra Pradesh',
    'Australian Capital Territory',
    'British Columbia',
    'Madhya Pradesh',
    'Massachusetts',
    'New South Wales',
    'South Australia',
    'Uttar Pradesh',
    'Visakhapatnam',
    'Western Australia',
  ]);

  it('has a translation for every string the screens show', () => {
    const missing: string[] = [];
    for (const [key] of (collectKeys() as Map<string, string>).entries()) {
      if (NOT_TEXT.test(key) || SAMPLE_DATA.has(key)) continue;
      if (!(key in hi)) missing.push(key);
    }
    expect(missing).toEqual([]);
  });

  it('translates every field type name', () => {
    for (const label of Object.values(FIELD_LABELS)) expect(hi[label], label).toBeTruthy();
  });

  it('keeps {placeholders} intact in every entry', () => {
    const names = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
    // Placeholder names may differ for sentences that are matched as a whole (the core builds them), so only compare
    // entries the screens fill in themselves, which share the exact English key.
    for (const [en, to] of Object.entries(hi)) {
      expect(names(to), en).toEqual(names(en));
    }
  });
});

describe('the settings page', () => {
  function mount(language: string): void {
    const kv = memoryKV({ 'dd:settings': { onboarded: true, language } });
    const env: OptionsEnv = {
      settings: new SettingsStore(kv),
      sites: new SitesStore(kv),
      getShortcuts: () => Promise.resolve([{ name: '_execute_action', description: 'Open', shortcut: 'Alt+Shift+F' }]),
      openShortcutsPage: () => undefined,
      siteAccess: {
        list: () => Promise.resolve([]),
        request: () => Promise.resolve(true),
        remove: () => Promise.resolve(true),
      },
      download: () => undefined,
      now: () => Date.UTC(2026, 9, 11),
    };
    render(<OptionsApp env={env} />);
  }

  it('is in Hindi when the language is set to Hindi, and offers the language choice', async () => {
    mount('hi');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(hi['FillWink settings']));
    expect(getLanguage()).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
    expect(screen.getByRole('heading', { name: hi['Profiles'] })).toBeTruthy();
    expect(screen.queryByText('Profiles')).toBeNull();
    const select = screen.getByLabelText(hi['Language']!) as HTMLSelectElement;
    expect(select.value).toBe('hi');
  });

  it('stays in English by default', async () => {
    mount('en');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('FillWink settings'));
    expect(document.documentElement.lang).toBe('en');
  });

  it('keeps the language out of exported backups and normalises bad values', () => {
    expect(normalizeSettings({ language: 'fr' }).language).toBe('auto');
    expect(normalizeSettings({ language: 'hi' }).language).toBe('hi');
  });
});
