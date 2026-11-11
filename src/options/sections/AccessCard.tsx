import { t } from '../../i18n';
import { useCallback, useEffect, useState } from 'react';
import { describeGrants, parseSiteInput, sitePattern, type GrantedSite } from '../../core/app';
import { XIcon } from '../../ui/icons';
import { Card, Chip, Field, TextInput } from '../../ui/form';
import { Button, IconButton } from '../../ui/primitives';
import type { OptionsEnv } from '../env';

/**
 * Sites where DummyDrop stays active without clicking its icon each time (optional host access,
 * granted per site). Nothing here is granted at install; every row was added by the user.
 */
export function AccessCard({ env }: { env: OptionsEnv }) {
  const [grants, setGrants] = useState<GrantedSite[] | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback((): void => {
    env.siteAccess
      .list()
      .then((patterns) => setGrants(describeGrants(patterns)))
      .catch(() => setGrants([]));
  }, [env]);

  useEffect(() => {
    refresh();
    return env.onSiteAccessChange?.(refresh);
  }, [env, refresh]);

  const add = (): void => {
    const parsed = parseSiteInput(draft);
    if (!parsed.ok) {
      setError(t(parsed.message));
      return;
    }
    // Started directly from the submit (a user gesture), as the browser requires.
    void env.siteAccess
      .request([sitePattern(parsed.host)])
      .then((granted) => {
        if (granted) {
          setDraft('');
          setError(null);
          refresh();
        } else {
          setError("Access wasn't granted. You can try again whenever you like.");
        }
      })
      .catch(() => setError("The browser couldn't add this site. Check the address and try again."));
  };

  const sites = grants?.filter((g) => g.kind === 'site') ?? [];
  const frames = grants?.filter((g) => g.kind === 'frame') ?? [];

  return (
    <Card
      id="access"
      title="Always-on sites"
      description="The browser lets DummyDrop into a page only after you click its icon. For sites you use a lot, you can let it stay active there, so the side panel keeps working across tabs and links without another click. You grant each site yourself and can remove it any time."
    >
      {grants === null ? (
        <p className="m-0 text-xs text-muted">{t('Loading…')}</p>
      ) : sites.length === 0 ? (
        <p className="m-0 mb-3 text-xs text-muted">
          {t('No sites yet. Add one below, or use the shield button in the popup on a page.')}
        </p>
      ) : (
        <ul className="m-0 mb-3 flex list-none flex-wrap gap-2 p-0" aria-label={t('Always-on sites')}>
          {sites.map((s) => (
            <li
              key={s.pattern}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-1 text-[13px]"
            >
              {s.label}
              <IconButton
                label={t('Remove {name}', { name: s.label })}
                className="h-6 w-6"
                onClick={() => void env.siteAccess.remove([s.pattern]).then(refresh)}
              >
                <XIcon size={12} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex max-w-[420px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Field label="Keep DummyDrop active on" error={error}>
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

      {frames.length > 0 && (
        <div className="mt-5">
          <p className="m-0 mb-2 flex items-center gap-2 text-[13px] font-medium">
            {t('Allowed for embedded frames')} <Chip>{frames.length}</Chip>
          </p>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={t('Sites allowed for embedded frames')}>
            {frames.map((s) => (
              <li
                key={s.pattern}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-1 text-[13px]"
              >
                {s.label}
                <IconButton
                  label={t('Remove {name}', { name: s.label })}
                  className="h-6 w-6"
                  onClick={() => void env.siteAccess.remove([s.pattern]).then(refresh)}
                >
                  <XIcon size={12} />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
