import { t } from '../../i18n';
import { useEffect, useState } from 'react';
import { isValidHost, normalizeHost, type Settings, type SiteRuleMode } from '../../core/storage';
import { XIcon } from '../../ui/icons';
import { Button, IconButton } from '../../ui/primitives';
import { Card, Field, Segmented, TextInput } from '../../ui/form';
import type { OptionsEnv, ShortcutInfo } from '../env';
import type { SaveFn } from '../types';

const RULE_MODES: { value: SiteRuleMode; label: string }[] = [
  { value: 'blocklist', label: 'Block these sites' },
  { value: 'allowlist', label: 'Only allow these sites' },
];

export function SitesCard({ settings, save }: { settings: Settings; save: SaveFn }) {
  const rules = settings.siteRules;
  const key = rules.mode === 'allowlist' ? 'allowlist' : 'blocklist';
  const list = rules[key];
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = (): void => {
    const host = normalizeHost(draft);
    if (!host || !isValidHost(host)) {
      setError('Enter a site like example.com (no spaces or paths).');
      return;
    }
    if (list.includes(host)) {
      setError('That site is already in the list.');
      return;
    }
    save((s) => void s.siteRules[key].push(host));
    setDraft('');
    setError(null);
  };

  return (
    <Card
      id="sites"
      title="Site rules"
      description="Decide where FillWink is allowed to run. A rule for example.com also covers its subdomains, like shop.example.com."
    >
      <Segmented
        name="site-mode"
        label="Site rule mode"
        value={rules.mode}
        options={RULE_MODES}
        onChange={(m) => save((s) => void (s.siteRules.mode = m))}
      />
      {rules.mode === 'allowlist' && list.length === 0 && (
        <p className="m-0 mt-3 text-xs text-warn">
          {t('The list is empty, so FillWink is turned off everywhere. Add a site to use it.')}
        </p>
      )}
      <ul
        className="m-0 my-3 flex list-none flex-wrap gap-2 p-0"
        aria-label={rules.mode === 'allowlist' ? t('Allowed sites') : t('Blocked sites')}
      >
        {list.length === 0 && rules.mode === 'blocklist' && (
          <li className="text-xs text-muted">{t('No blocked sites.')}</li>
        )}
        {list.map((h) => (
          <li
            key={h}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-1 text-[13px]"
          >
            {h}
            <IconButton
              label={t('Remove {name}', { name: h })}
              className="h-6 w-6"
              onClick={() => save((s) => void (s.siteRules[key] = s.siteRules[key].filter((x) => x !== h)))}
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
        <Field label={rules.mode === 'allowlist' ? 'Allow a site' : 'Block a site'} error={error}>
          {(p) => (
            <TextInput
              {...p}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              placeholder="example.com"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        <Button type="submit" className="mt-[22px]">
          {t('Add')}
        </Button>
      </form>
    </Card>
  );
}

const COMMAND_NAMES: Record<string, string> = {
  _execute_action: 'Open FillWink',
  'fill-all-active-profile': 'Fill all fields with the active profile',
  'fill-focused-field': 'Fill only the field the cursor is in',
  'fill-next-field': 'Fill the next empty field',
};

export function ShortcutsCard({ env }: { env: OptionsEnv }) {
  const [shortcuts, setShortcuts] = useState<ShortcutInfo[] | null>(null);
  useEffect(() => {
    let alive = true;
    env
      .getShortcuts()
      .then((s) => alive && setShortcuts(s))
      .catch(() => alive && setShortcuts([]));
    return () => {
      alive = false;
    };
  }, [env]);

  return (
    <Card
      id="shortcuts"
      title="Keyboard shortcuts"
      description="Shortcuts are managed by the browser. Change them on the extensions shortcuts page."
    >
      {shortcuts === null ? (
        <p className="m-0 text-xs text-muted">{t('Loading…')}</p>
      ) : (
        <dl className="m-0 mb-4 divide-y divide-line rounded-control border border-line">
          {shortcuts
            .filter((s) => s.name in COMMAND_NAMES)
            .map((s) => (
              <div key={s.name} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <dt className="text-[13px]">{t(COMMAND_NAMES[s.name] ?? s.name)}</dt>
                <dd className="m-0">
                  {s.shortcut ? (
                    <kbd className="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-xs">
                      {s.shortcut}
                    </kbd>
                  ) : (
                    <span className="text-xs text-muted">{t('Not set')}</span>
                  )}
                </dd>
              </div>
            ))}
        </dl>
      )}
      <Button onClick={env.openShortcutsPage}>{t('Change shortcuts')}</Button>
    </Card>
  );
}
