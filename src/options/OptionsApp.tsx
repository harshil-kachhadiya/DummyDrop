import { useCallback, useEffect, useRef, useState } from 'react';
import { type Settings } from '../core/storage';
import { customChoice } from '../core/types';
import { t, useLanguage } from '../i18n';
import { AnimatedLogo } from '../ui/AnimatedLogo';
import { CheckIcon } from '../ui/icons';
import { useSettings, useSites, useTheme } from '../ui/hooks';
import type { OptionsEnv } from './env';
import { EmailCard, GeneralCard, PasswordCard } from './sections/Basics';
import { AccessCard } from './sections/AccessCard';
import { BackupCard } from './sections/BackupCard';
import { CustomFieldsCard } from './sections/CustomFieldsCard';
import { DataCard } from './sections/DataCard';
import { ProfilesCard } from './sections/ProfilesCard';
import { ShortcutsCard, SitesCard } from './sections/SitesShortcutsCards';

const NAV = [
  ['general', 'General'],
  ['email', 'Email domains'],
  ['password', 'Passwords'],
  ['data', 'Data sources'],
  ['custom', 'Your own fields'],
  ['profiles', 'Profiles'],
  ['sites', 'Site rules'],
  ['access', 'Always-on sites'],
  ['shortcuts', 'Shortcuts'],
  ['backup', 'Import & export'],
  ['reset', 'Reset'],
] as const;

export function OptionsApp({ env }: { env: OptionsEnv }) {
  const { settings, update } = useSettings(env.settings);
  const sites = useSites(env.sites);
  useTheme(settings?.theme);
  useLanguage(settings?.language);
  // One reference "now" per page view keeps rendering pure and validation consistent.
  const [now] = useState(() => env.now());

  const [saved, setSaved] = useState<'saved' | 'failed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((what: 'saved' | 'failed') => {
    setSaved(what);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(null), what === 'saved' ? 2200 : 8000);
  }, []);
  const flashSaved = useCallback(() => flash('saved'), [flash]);
  const save = useCallback(
    (mutate: (draft: Settings) => void) => {
      void update(mutate).then((stored) => flash(stored ? 'saved' : 'failed'));
    },
    [update, flash],
  );

  // The sections only exist once settings have loaded, after the browser already tried (and failed)
  // to jump to `#access`: do it again when the page is ready, so deep links from the popup land.
  const ready = settings !== null;
  useEffect(() => {
    if (!ready) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [ready]);

  if (!settings) return <div aria-busy="true" />;

  return (
    <div className="mx-auto max-w-[980px] px-6 pb-16 pt-8">
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <AnimatedLogo size={36} mode="once" replayOnHover />
          <div>
            <h1 className="m-0 text-xl font-semibold tracking-tight">{t('FillWink settings')}</h1>
            <p className="m-0 text-[13px] text-muted">
              {t('Everything is stored on this device. Changes apply instantly.')}
            </p>
          </div>
        </div>
        <p
          role="status"
          aria-live="polite"
          className={`m-0 flex items-center gap-1.5 text-[13px] ${saved === 'failed' ? 'text-danger' : 'text-success'} transition-opacity duration-150 ${saved ? 'opacity-100' : 'opacity-0'}`}
        >
          {saved === 'failed' && t("Couldn't save. Your last change was not kept.")}
          {saved === 'saved' && (
            <>
              <CheckIcon size={14} />
              {t('All changes saved')}
            </>
          )}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-[180px_minmax(0,1fr)] md:gap-8">
        <nav aria-label={t('Settings sections')} className="min-w-0 md:sticky md:top-6 md:self-start">
          <ul className="m-0 flex list-none gap-1 overflow-x-auto p-0 md:flex-col">
            {NAV.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="block whitespace-nowrap rounded-control px-3 py-1.5 text-[13px] text-muted no-underline transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
                >
                  {t(label)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main className="min-w-0 space-y-5">
          <GeneralCard settings={settings} save={save} />
          <EmailCard settings={settings} save={save} />
          <PasswordCard settings={settings} save={save} />
          <DataCard settings={settings} save={save} now={now} />
          <CustomFieldsCard
            settings={settings}
            save={save}
            onDelete={(id) => void env.sites.forgetType(customChoice(id)).catch(() => undefined)}
          />
          <ProfilesCard settings={settings} save={save} now={now} />
          <SitesCard settings={settings} save={save} />
          <AccessCard env={env} />
          <ShortcutsCard env={env} />
          <BackupCard env={env} settings={settings} sites={sites} onSaved={flashSaved} />
        </main>
      </div>
    </div>
  );
}
