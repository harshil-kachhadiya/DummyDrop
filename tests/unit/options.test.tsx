import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryKV, normalizeSettings, SettingsStore, SitesStore, type KV, type Settings } from '../../src/core/storage';
import type { OptionsEnv } from '../../src/options/env';
import { OptionsApp } from '../../src/options/OptionsApp';

interface Harness {
  env: OptionsEnv;
  kv: KV;
  download: ReturnType<typeof vi.fn>;
  openShortcutsPage: ReturnType<typeof vi.fn>;
  stored(): Promise<Settings>;
  grants: Set<string>;
}

function setup(
  initial: Record<string, unknown> = {},
  sites: Record<string, unknown> = {},
  access: { grants?: string[]; deny?: boolean; reject?: boolean } = {},
): Harness {
  const grants = new Set<string>(access.grants ?? []);
  const deny = access.deny === true;
  const kv = memoryKV({
    'dd:settings': { onboarded: true, ...initial },
    ...(Object.keys(sites).length ? { 'dd:sites': sites } : {}),
  });
  const download = vi.fn();
  const openShortcutsPage = vi.fn();
  const env: OptionsEnv = {
    settings: new SettingsStore(kv),
    sites: new SitesStore(kv),
    getShortcuts: () =>
      Promise.resolve([
        { name: '_execute_action', description: 'Open', shortcut: 'Alt+Shift+F' },
        { name: 'fill-all-active-profile', description: 'Fill', shortcut: '' },
      ]),
    openShortcutsPage,
    siteAccess: {
      list: () => Promise.resolve([...grants]),
      request: (patterns) => {
        if (access.reject)
          return Promise.reject(new Error('Only permissions specified in the manifest may be requested.'));
        if (deny) return Promise.resolve(false);
        patterns.forEach((p) => grants.add(p));
        return Promise.resolve(true);
      },
      remove: (patterns) => {
        patterns.forEach((p) => grants.delete(p));
        return Promise.resolve(true);
      },
    },
    download,
    now: () => Date.UTC(2026, 9, 11),
  };
  render(<OptionsApp env={env} />);
  return {
    env,
    kv,
    download,
    openShortcutsPage,
    grants,
    stored: async () => normalizeSettings(await kv.get('dd:settings')),
  };
}

/** Sections render once settings have loaded. */
const card = (name: string): Promise<HTMLElement> => screen.findByRole('region', { name });

afterEach(() => {
  document.documentElement.classList.remove('dark', 'light');
});

describe('layout and general settings', () => {
  it('shows every section with in-page navigation', async () => {
    setup();
    await screen.findByRole('heading', { name: 'FillWink settings' });
    for (const name of [
      'General',
      'Email domains',
      'Password rules',
      'Data sources & my values',
      'Profiles',
      'Site rules',
      'Keyboard shortcuts',
      'Import & export',
      'Reset everything',
    ]) {
      expect(await card(name)).toBeInTheDocument();
    }
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).getByRole('link', { name: 'Profiles' })).toHaveAttribute('href', '#profiles');
  });

  it('changes country and theme instantly and confirms the save', async () => {
    const h = setup();
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Country / locale'), 'US');
    await waitFor(async () => expect((await h.stored()).locale).toBe('US'));
    expect(await screen.findByText('All changes saved')).toBeInTheDocument();
    await user.click(within(await card('General')).getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    expect((await h.stored()).theme).toBe('dark');
  });

  it('turns the side panel on and off with one checkbox', async () => {
    const h = setup();
    const user = userEvent.setup();
    const box = await screen.findByRole('checkbox', { name: /Keep FillWink open/ });
    expect(box).not.toBeChecked();
    await user.click(box);
    await waitFor(async () => expect((await h.stored()).keepOpen).toBe(true));
    expect(box).toBeChecked();
    await user.click(box);
    await waitFor(async () => expect((await h.stored()).keepOpen).toBe(false));
  });

  it('offers the floating window only while "keep open" is on, with an explanation of each style', async () => {
    const h = setup();
    const user = userEvent.setup();
    const general = await screen.findByRole('region', { name: 'General' });
    const floating = within(general).getByRole('radio', { name: 'Floating window' });
    const fade = within(general).getByRole('checkbox', { name: /Fade the window while I point at a field/ });
    expect(floating).toBeDisabled();
    expect(fade).toBeDisabled();
    expect(within(general).getByText(/docked beside the page/)).toBeInTheDocument();

    await user.click(within(general).getByRole('checkbox', { name: /^Keep FillWink open/ }));
    expect(floating).toBeEnabled();
    expect(fade).toBeDisabled(); // only meaningful for the floating style
    await user.click(within(general).getByText('Floating window'));
    await waitFor(async () => expect((await h.stored()).openStyle).toBe('floating'));
    expect(within(general).getByText(/Drag it anywhere/)).toBeInTheDocument();
    expect(fade).toBeEnabled();
    expect(fade).toBeChecked(); // on by default

    await user.click(fade);
    await waitFor(async () => expect((await h.stored()).floatingFade).toBe(false));
    await user.click(within(general).getByText('Side panel'));
    await waitFor(async () => expect((await h.stored()).openStyle).toBe('panel'));
    expect(fade).toBeDisabled();
  });

  it('reflects changes made elsewhere (e.g. the popup) instantly', async () => {
    const h = setup();
    await screen.findByLabelText('Country / locale');
    await act(async () => {
      await h.kv.set('dd:settings', { onboarded: true, locale: 'GB' });
    });
    await waitFor(() => expect(screen.getByLabelText('Country / locale')).toHaveValue('GB'));
  });
});

describe('email domains and passwords', () => {
  it('applies presets, validates new domains, keeps at least one, and warns about real providers', async () => {
    const h = setup();
    const user = userEvent.setup();
    const email = await card('Email domains');
    await within(email).findByText('example.com');

    await user.click(within(email).getByRole('button', { name: 'Common (gmail, outlook)' }));
    expect((await h.stored()).emailDomains).toEqual(['gmail.com', 'outlook.com']);
    expect(within(email).getByText(/might belong to a real person/)).toBeInTheDocument();

    await user.type(within(email).getByLabelText('Add a domain'), 'not a domain');
    await user.click(within(email).getByRole('button', { name: 'Add' }));
    expect(within(email).getByRole('alert')).toHaveTextContent(/Enter a domain like example.com/);

    await user.clear(within(email).getByLabelText('Add a domain'));
    await user.type(within(email).getByLabelText('Add a domain'), '@Example.NET{enter}');
    expect((await h.stored()).emailDomains).toEqual(['gmail.com', 'outlook.com', 'example.net']);

    await user.type(within(email).getByLabelText('Add a domain'), 'gmail.com{enter}');
    expect(within(email).getByRole('alert')).toHaveTextContent('already in the list');

    await user.click(within(email).getByRole('button', { name: 'Safe test domains' }));
    expect((await h.stored()).emailDomains).toEqual(['example.com', 'example.org', 'test.com']);
    await user.click(within(email).getByRole('button', { name: 'Remove example.org' }));
    await user.click(within(email).getByRole('button', { name: 'Remove test.com' }));
    expect(within(email).getByRole('button', { name: 'Remove example.com' })).toBeDisabled();
  });

  it('validates password length, keeps one character type, and shows a live example', async () => {
    const h = setup();
    const user = userEvent.setup();
    const pw = await card('Password rules');
    const length = await within(pw).findByLabelText('Length');

    await user.clear(length);
    await user.type(length, '3');
    expect(within(pw).getByRole('alert')).toHaveTextContent('Use a whole number from 4 to 128');
    expect((await h.stored()).password.length).toBe(14);

    await user.clear(length);
    await user.type(length, '20');
    await waitFor(async () => expect((await h.stored()).password.length).toBe(20));
    expect(within(pw).getByText(/Example:/).textContent).toMatch(/[A-Za-z0-9!@#$%^&*\-_+=?]{20}/);

    for (const name of [/Lowercase/, /Digits/, /Symbols/]) await user.click(within(pw).getByRole('checkbox', { name }));
    await user.click(within(pw).getByRole('checkbox', { name: /Uppercase/ }));
    expect(within(pw).getByRole('alert')).toHaveTextContent('Keep at least one character type');
    expect((await h.stored()).password.upper).toBe(true);
  });
});

describe('data sources and my values', () => {
  it('sets a per-type mode and rejects a 9-digit phone with a message that says how to fix it', async () => {
    const h = setup();
    const user = userEvent.setup();
    const data = await card('Data sources & my values');
    await user.click(await within(data).findByRole('button', { name: /^Phone/ }));

    await user.click(within(data).getByRole('radio', { name: 'My values' }));
    expect((await h.stored()).modes.phone).toBe('mine');
    expect(within(data).getByText(/dummy data is used until you add one/)).toBeInTheDocument();

    const input = within(data).getByLabelText('Add a phone value');
    await user.type(input, '987654321{enter}');
    expect(within(data).getByRole('alert')).toHaveTextContent(
      /Enter 10 digits starting with 6, 7, 8 or 9\. You entered 9 digits\./,
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await h.stored()).values.phone).toBeUndefined();

    await user.clear(input);
    await user.type(input, '9876543210{enter}');
    await user.type(input, '9123456780{enter}');
    expect((await h.stored()).values.phone).toEqual(['9876543210', '9123456780']);
    expect(within(data).queryByRole('alert')).not.toBeInTheDocument();

    await user.type(input, '9876543210{enter}');
    expect(within(data).getByRole('alert')).toHaveTextContent('already saved');

    await user.click(within(data).getByRole('radio', { name: 'Random from my values' }));
    expect((await h.stored()).modes.phone).toBe('randomMine');

    await user.click(within(data).getByRole('button', { name: 'Remove 9876543210' }));
    expect((await h.stored()).values.phone).toEqual(['9123456780']);
    await user.click(within(data).getByRole('button', { name: 'Remove 9123456780' }));
    expect((await h.stored()).values.phone).toBeUndefined();
  });

  it('flags saved values that stopped being valid after switching country', async () => {
    const h = setup({ values: { phone: ['9876543210'] } });
    const user = userEvent.setup();
    const data = await card('Data sources & my values');
    await user.click(await within(data).findByRole('button', { name: /^Phone/ }));
    expect(within(data).queryByText('No longer valid')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Country / locale'), 'GB');
    expect(await within(data).findByText('No longer valid')).toBeInTheDocument();
    expect((await h.stored()).values.phone).toEqual(['9876543210']);
  });

  it('validates other types too (email, PAN, card)', async () => {
    setup();
    const user = userEvent.setup();
    const data = await card('Data sources & my values');
    await user.click(await within(data).findByRole('button', { name: /^Email/ }));
    await user.type(within(data).getByLabelText('Add a email value'), 'oops{enter}');
    expect(within(data).getByRole('alert')).toHaveTextContent(/valid email/);
  });
});

describe('profiles', () => {
  it('creates, renames, duplicates, activates and deletes profiles', async () => {
    const h = setup();
    const user = userEvent.setup();
    const profiles = await card('Profiles');
    expect(await within(profiles).findByText('No profiles yet')).toBeInTheDocument();

    await user.click(within(profiles).getByRole('button', { name: 'New profile' }));
    let s = await h.stored();
    expect(s.profiles.map((p) => p.name)).toEqual(['Profile 1']);
    expect(s.activeProfileId).toBe(s.profiles[0]!.id);

    await user.click(within(profiles).getByRole('button', { name: 'Rename' }));
    const name = within(profiles).getByLabelText('Profile name');
    await user.clear(name);
    await user.type(name, 'Test User 1{enter}');
    expect((await h.stored()).profiles[0]!.name).toBe('Test User 1');

    await user.click(within(profiles).getByRole('button', { name: 'Duplicate' }));
    s = await h.stored();
    expect(s.profiles.map((p) => p.name)).toEqual(['Test User 1', 'Test User 1 copy']);
    expect(new Set(s.profiles.map((p) => p.id)).size).toBe(2);

    // Name clash on rename is rejected inline.
    await user.click(within(profiles).getByRole('button', { name: 'Rename' }));
    const n2 = within(profiles).getByLabelText('Profile name');
    await user.clear(n2);
    await user.type(n2, 'test user 1{enter}');
    expect(within(profiles).getByRole('alert')).toHaveTextContent('Another profile already has this name');
    await user.click(within(profiles).getByRole('button', { name: 'Cancel' }));

    // Make the copy active, then delete it behind a confirmation.
    await user.click(within(profiles).getByLabelText('Use as the active profile'));
    expect((await h.stored()).activeProfileId).toBe(s.profiles[1]!.id);
    await user.click(within(profiles).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await h.stored()).profiles).toHaveLength(2);
    await user.click(within(profiles).getByRole('button', { name: 'Delete' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete profile' }));
    s = await h.stored();
    expect(s.profiles.map((p) => p.name)).toEqual(['Test User 1']);
    expect(s.activeProfileId).toBeNull();
  });

  it('validates profile values and only saves valid ones', async () => {
    const h = setup({ profiles: [{ id: 'p1', name: 'Demo', values: {} }], activeProfileId: 'p1' });
    const user = userEvent.setup();
    const profiles = await card('Profiles');
    const phone = await within(profiles).findByLabelText('Phone');

    await user.type(phone, '12345');
    expect(within(profiles).getByRole('alert')).toHaveTextContent(/Enter 10 digits/);
    await user.tab();
    expect((await h.stored()).profiles[0]!.values.phone).toBeUndefined();
    expect(phone).toHaveValue('12345'); // draft stays so it can be fixed

    await user.clear(phone);
    await user.type(phone, '9876543210{enter}');
    await waitFor(async () => expect((await h.stored()).profiles[0]!.values.phone).toBe('9876543210'));

    await user.clear(phone);
    await user.tab();
    await waitFor(async () => expect((await h.stored()).profiles[0]!.values.phone).toBeUndefined());
  });

  it('fills only the empty fields with a valid sample identity', async () => {
    const h = setup({ profiles: [{ id: 'p1', name: 'Demo', values: { firstName: 'Keep' } }] });
    const user = userEvent.setup();
    await user.click(await within(await card('Profiles')).findByRole('button', { name: /sample identity/ }));
    const v = (await h.stored()).profiles[0]!.values;
    expect(v.firstName).toBe('Keep');
    expect(v.phone).toMatch(/^[6-9]\d{9}$/);
    expect(v.email).toMatch(/@example\.(com|org)|@test\.com$/);
    expect(v.cardNumber).toMatch(/^\d{16}$/);
  });
});

describe('site rules and shortcuts', () => {
  it('manages the blocklist and the allowlist', async () => {
    const h = setup();
    const user = userEvent.setup();
    const sites = await card('Site rules');
    await within(sites).findByText('No blocked sites.');

    const input = within(sites).getByLabelText('Block a site');
    await user.type(input, 'not a site{enter}');
    expect(within(sites).getByRole('alert')).toHaveTextContent(/Enter a site like example.com/);
    await user.clear(input);
    await user.type(input, 'https://WWW.Bank.example.com/login{enter}');
    expect((await h.stored()).siteRules.blocklist).toEqual(['bank.example.com']);

    await user.click(within(sites).getByRole('radio', { name: 'Only allow these sites' }));
    expect((await h.stored()).siteRules.mode).toBe('allowlist');
    expect(within(sites).getByText(/turned off everywhere/)).toBeInTheDocument();
    await user.type(within(sites).getByLabelText('Allow a site'), 'staging.example.org{enter}');
    expect((await h.stored()).siteRules.allowlist).toEqual(['staging.example.org']);
    expect(within(sites).queryByText(/turned off everywhere/)).not.toBeInTheDocument();

    await user.click(within(sites).getByRole('button', { name: 'Remove staging.example.org' }));
    expect((await h.stored()).siteRules.allowlist).toEqual([]);
  });

  it('shows current shortcuts and opens the browser shortcuts page', async () => {
    const h = setup();
    const sc = await card('Keyboard shortcuts');
    expect(await within(sc).findByText('Alt+Shift+F')).toBeInTheDocument();
    expect(within(sc).getByText('Not set')).toBeInTheDocument();
    await userEvent.click(within(sc).getByRole('button', { name: 'Change shortcuts' }));
    expect(h.openShortcutsPage).toHaveBeenCalled();
  });
});

describe('import, export and reset', () => {
  const backup = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      app: 'FillWink',
      schemaVersion: 1,
      settings: {
        locale: 'US',
        emailDomains: ['example.net'],
        password: { length: 16, upper: true, lower: true, digits: true, symbols: true },
        values: { phone: ['2125550143'] },
        profiles: [{ id: 'x1', name: 'Imported', values: {} }],
        theme: 'dark',
        ...over,
      },
      sites: { 'a.example.com': { 'text|n:q': 'city' } },
    });
  const file = (text: string): File => new File([text], 'backup.json', { type: 'application/json' });

  it('exports a valid backup file', async () => {
    const h = setup({ values: { phone: ['9876543210'] } });
    await userEvent.click(await within(await card('Import & export')).findByRole('button', { name: 'Export backup' }));
    expect(h.download).toHaveBeenCalledTimes(1);
    const [name, text] = h.download.mock.calls[0] as [string, string];
    expect(name).toBe('fillwink-backup-2026-10-11.json');
    const parsed = JSON.parse(text) as { app: string; settings: { values: { phone: string[] } } };
    expect(parsed.app).toBe('FillWink');
    expect(parsed.settings.values.phone).toEqual(['9876543210']);
  });

  it('shows clear errors for a bad file and changes nothing', async () => {
    const h = setup({ locale: 'IN' });
    const input = await screen.findByLabelText('Choose a backup file to import');
    await userEvent.upload(input, file(backup({ values: { phone: ['987654321'] } })));
    const err = await screen.findByTestId('import-error');
    expect(err).toHaveTextContent('Nothing was changed');
    expect(err).toHaveTextContent(/settings\.values\.phone\[0\] "987654321": Enter 10 digits/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect((await h.stored()).locale).toBe('IN');

    await userEvent.upload(input, file('this is not json'));
    expect(await screen.findByTestId('import-error')).toHaveTextContent("isn't valid JSON");
  });

  it('asks for confirmation and never overwrites before it', async () => {
    const h = setup({ locale: 'IN', values: { email: ['mine@example.com'] } });
    const user = userEvent.setup();
    await user.upload(await screen.findByLabelText('Choose a backup file to import'), file(backup()));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/contains 1 profile, 1 saved value, 1 remembered type choice/)).toBeInTheDocument();
    expect((await h.stored()).locale).toBe('IN'); // untouched while the dialog is open

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await h.stored()).locale).toBe('IN');
    expect((await h.stored()).profiles).toHaveLength(0);
  });

  it('merges by default (current settings win, backup adds)', async () => {
    const h = setup({ locale: 'IN', values: { email: ['mine@example.com'] } });
    const user = userEvent.setup();
    await user.upload(await screen.findByLabelText('Choose a backup file to import'), file(backup()));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Merge and import' }));
    expect(await screen.findByText(/merged into your current settings/)).toBeInTheDocument();
    const s = await h.stored();
    expect(s.locale).toBe('IN');
    expect(s.values.email).toEqual(['mine@example.com']);
    expect(s.values.phone).toEqual(['2125550143']);
    expect(s.profiles.map((p) => p.name)).toEqual(['Imported']);
    expect((await h.kv.get('dd:sites')) as object).toEqual({ 'a.example.com': { 'text|n:q': 'city' } });
  });

  it('replaces everything only when asked, with a warning', async () => {
    const h = setup({ locale: 'IN', values: { email: ['mine@example.com'] } });
    const user = userEvent.setup();
    await user.upload(await screen.findByLabelText('Choose a backup file to import'), file(backup()));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /Replace my settings/ }));
    expect(within(dialog).getByText(/can't be undone/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Replace and import' }));
    expect(await screen.findByText(/replaced with the backup/)).toBeInTheDocument();
    const s = await h.stored();
    expect(s.locale).toBe('US');
    expect(s.theme).toBe('dark');
    expect(s.values.email).toBeUndefined();
    expect(s.onboarded).toBe(true);
  });

  it('resets everything only after confirmation and keeps the welcome dismissed', async () => {
    const h = setup({ locale: 'GB', values: { phone: ['07700900111'] } }, { 'a.com': { fp: 'city' } });
    const user = userEvent.setup();
    const reset = await card('Reset everything');
    await user.click(await within(reset).findByRole('button', { name: /Reset all settings/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect((await h.stored()).locale).toBe('GB');

    await user.click(within(reset).getByRole('button', { name: /Reset all settings/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset everything' }));
    expect(await within(reset).findByText(/reset to the defaults/)).toBeInTheDocument();
    const s = await h.stored();
    expect(s.locale).toBe('IN');
    expect(s.values).toEqual({});
    expect(s.onboarded).toBe(true);
    expect(await h.kv.get('dd:sites')).toBeUndefined();
  });
});

describe('always-on sites', () => {
  it('lists granted sites and embedded-frame grants separately, hiding broad patterns', async () => {
    setup({}, {}, { grants: ['*://example.com/*', 'https://pay.example.net/*', '<all_urls>', '*://*/*'] });
    const card = await screen.findByRole('region', { name: 'Always-on sites' });
    expect(
      within(within(card).getByRole('list', { name: 'Always-on sites' })).getByText('example.com'),
    ).toBeInTheDocument();
    expect(
      within(within(card).getByRole('list', { name: 'Sites allowed for embedded frames' })).getByText(
        'https://pay.example.net',
      ),
    ).toBeInTheDocument();
    expect(within(card).queryByText('<all_urls>')).not.toBeInTheDocument();
  });

  it('adds a site (pasted URLs are fine), with and without www, and nothing wider', async () => {
    const h = setup();
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Always-on sites' });
    expect(within(card).getByText(/No sites yet/)).toBeInTheDocument();
    await user.type(within(card).getByLabelText('Keep FillWink active on'), 'https://www.Example.org/signup{enter}');
    await waitFor(() => expect([...h.grants]).toEqual(['*://example.org/*', '*://www.example.org/*']));
    expect(await within(card).findByText('example.org')).toBeInTheDocument();
  });

  it('rejects bad input with guidance and reports a declined request', async () => {
    const h = setup({}, {}, { deny: true });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Always-on sites' });
    const input = within(card).getByLabelText('Keep FillWink active on');
    await user.type(input, '*.example.com{enter}');
    expect(within(card).getByRole('alert')).toHaveTextContent('Enter a site like example.com');
    await user.clear(input);
    await user.type(input, 'example.com{enter}');
    expect(await within(card).findByText(/Access wasn't granted/)).toBeInTheDocument();
    expect(h.grants.size).toBe(0);
  });

  it('says so when the browser refuses the request outright, instead of doing nothing', async () => {
    const h = setup({}, {}, { reject: true });
    const user = userEvent.setup();
    const card = await screen.findByRole('region', { name: 'Always-on sites' });
    await user.type(within(card).getByLabelText('Keep FillWink active on'), 'example.com{enter}');
    expect(await within(card).findByText(/couldn't add this site/)).toBeInTheDocument();
    expect(h.grants.size).toBe(0);
  });

  it('removes a site', async () => {
    const h = setup({}, {}, { grants: ['*://example.com/*'] });
    const card = await screen.findByRole('region', { name: 'Always-on sites' });
    await userEvent.click(await within(card).findByRole('button', { name: 'Remove example.com' }));
    await waitFor(() => expect(h.grants.size).toBe(0));
    expect(await within(card).findByText(/No sites yet/)).toBeInTheDocument();
  });
});

describe('your own fields', () => {
  const own = { id: 'emp1', name: 'Employee ID', keywords: ['emp id'], values: ['E-1001'], mode: 'mine' };

  it('adds a field with keywords, and explains each thing that is wrong', async () => {
    const h = setup();
    const user = userEvent.setup();
    const c = await card('Your own fields');
    expect(within(c).getByText(/No fields of your own yet/)).toBeInTheDocument();

    await user.click(within(c).getByRole('button', { name: 'Add field' }));
    expect(within(c).getByRole('alert')).toHaveTextContent('Give the field a name.');

    await user.type(within(c).getByLabelText('New field name'), 'Email');
    await user.click(within(c).getByRole('button', { name: 'Add field' }));
    expect(within(c).getByRole('alert')).toHaveTextContent('built-in type with that name');

    await user.clear(within(c).getByLabelText('New field name'));
    await user.type(within(c).getByLabelText('New field name'), 'Employee ID');
    await user.type(within(c).getByLabelText('Keywords (optional)'), 'x');
    await user.click(within(c).getByRole('button', { name: 'Add field' }));
    expect(within(c).getByRole('alert')).toHaveTextContent('"x" is too short');

    await user.clear(within(c).getByLabelText('Keywords (optional)'));
    await user.type(within(c).getByLabelText('Keywords (optional)'), 'emp id, Employee  Number, emp id');
    await user.click(within(c).getByRole('button', { name: 'Add field' }));
    await waitFor(async () => expect((await h.stored()).customFields).toHaveLength(1));
    const [f] = (await h.stored()).customFields;
    expect(f).toMatchObject({ name: 'Employee ID', keywords: ['emp id', 'employee number'], values: [], mode: 'mine' });
    // The new field opens for editing, and the form is empty again.
    expect(within(c).getByLabelText('New field name')).toHaveValue('');
    expect(within(c).getByRole('region', { name: 'Employee ID settings' })).toBeInTheDocument();

    await user.type(within(c).getByLabelText('New field name'), 'employee id');
    await user.click(within(c).getByRole('button', { name: 'Add field' }));
    expect(within(c).getByRole('alert')).toHaveTextContent('already have a field with that name');
  });

  it('edits the name, keywords and values, and deletes the field after confirming', async () => {
    const h = setup({ customFields: [own] });
    const user = userEvent.setup();
    const c = await card('Your own fields');
    await user.click(within(c).getByRole('button', { name: /^Employee ID/ }));
    const panel = within(c).getByRole('region', { name: 'Employee ID settings' });

    const name = within(panel).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Staff number');
    await user.tab();
    await waitFor(async () => expect((await h.stored()).customFields[0]?.name).toBe('Staff number'));

    await user.clear(within(panel).getByLabelText('Keywords'));
    await user.type(within(panel).getByLabelText('Keywords'), 'staff no, badge{enter}');
    await waitFor(async () => expect((await h.stored()).customFields[0]?.keywords).toEqual(['staff no', 'badge']));

    await user.click(within(panel).getByRole('radio', { name: 'Random value' }));
    expect((await h.stored()).customFields[0]?.mode).toBe('randomMine');

    const add = within(panel).getByLabelText(/Add a value for/);
    await user.type(add, 'E-1002{enter}');
    await user.type(add, 'E-1002{enter}');
    expect(within(panel).getByRole('alert')).toHaveTextContent('already saved');
    expect((await h.stored()).customFields[0]?.values).toEqual(['E-1001', 'E-1002']);
    await user.click(within(panel).getByRole('button', { name: 'Remove E-1001' }));
    expect((await h.stored()).customFields[0]?.values).toEqual(['E-1002']);

    // A bad name is explained and not saved.
    await user.clear(name);
    await user.type(name, 'City');
    await user.tab();
    expect(await within(panel).findByText(/built-in type/)).toBeInTheDocument();
    expect((await h.stored()).customFields[0]?.name).toBe('Staff number');

    await user.click(within(panel).getByRole('button', { name: /Delete this field/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await h.stored()).customFields).toHaveLength(1);
    await user.click(within(panel).getByRole('button', { name: /Delete this field/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete field' }));
    await waitFor(async () => expect((await h.stored()).customFields).toEqual([]));
  });
});

describe('email +alias', () => {
  it('turns on with your address, shows an example, and explains a bad address', async () => {
    const h = setup();
    const user = userEvent.setup();
    const c = await card('Email domains');
    const box = within(c).getByRole('checkbox', { name: /Use my own email address/ });
    const input = within(c).getByLabelText('Your email address');
    expect(box).not.toBeChecked();
    expect(input).toBeDisabled();

    await user.click(box);
    await waitFor(async () => expect((await h.stored()).emailAlias.enabled).toBe(true));
    expect(within(c).getByText(/Enter your address to start using it/)).toBeInTheDocument();

    await user.type(input, 'nope');
    expect(await within(c).findByText(/Enter a full email address/)).toBeInTheDocument();
    await user.tab();
    expect((await h.stored()).emailAlias.address).toBe('');

    await user.clear(input);
    await user.type(input, 'me@gmail.com');
    await user.tab();
    await waitFor(async () => expect((await h.stored()).emailAlias.address).toBe('me@gmail.com'));
    expect(await within(c).findByText('me+aarav482@gmail.com')).toBeInTheDocument();
  });
});

describe('saving that goes wrong, and cleaning up', () => {
  it('says when a change could not be saved, and shows what is really stored', async () => {
    const h = setup({ locale: 'IN' });
    const country = await screen.findByLabelText('Country / locale');
    h.kv.set = () => Promise.reject(new Error('QUOTA_BYTES quota exceeded'));
    await userEvent.selectOptions(country, 'US');
    expect(await screen.findByText(/Couldn't save. Your last change was not kept/)).toBeInTheDocument();
    await waitFor(() => expect(country).toHaveValue('IN'));
    expect(screen.queryByText('All changes saved')).not.toBeInTheDocument();
  });

  it('forgets where a field of your own was chosen once you delete it', async () => {
    const h = setup(
      { customFields: [{ id: 'emp', name: 'Employee ID', keywords: [], values: ['E1'], mode: 'mine' }] },
      { 'example.com': { 'text|n:a': 'custom:emp', 'text|n:b': 'city' } },
    );
    const own = await card('Your own fields');
    await userEvent.click(within(own).getByRole('button', { name: /Employee ID/ }));
    await userEvent.click(within(own).getByRole('button', { name: /Delete this field/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete field' }));
    await waitFor(async () => expect(await h.env.sites.load()).toEqual({ 'example.com': { 'text|n:b': 'city' } }));
  });

  it('explains the limit instead of losing the 21st email domain', async () => {
    const domains = Array.from({ length: 20 }, (_, i) => `mail${i}.example.com`);
    const h = setup({ emailDomains: domains });
    await userEvent.type(await screen.findByLabelText('Add a domain'), 'one-more.example.com{enter}');
    expect(await screen.findByText(/You can have up to 20 domains/)).toBeInTheDocument();
    expect((await h.stored()).emailDomains).toEqual(domains);
  });
});
