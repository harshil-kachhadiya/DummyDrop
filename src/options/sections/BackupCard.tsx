import { t } from '../../i18n';
import { useRef, useState } from 'react';
import {
  applyImport,
  buildExport,
  exportFileName,
  parseImport,
  serializeExport,
  type ImportMode,
  type ParsedImport,
  type Settings,
  type SiteMemory,
} from '../../core/storage';
import { AlertIcon, CheckIcon } from '../../ui/icons';
import { Card } from '../../ui/form';
import { Button, Dialog } from '../../ui/primitives';
import type { OptionsEnv } from '../env';

type ImportState =
  | { kind: 'idle' }
  | { kind: 'error'; fileName: string; errors: string[] }
  | { kind: 'confirm'; fileName: string; data: ParsedImport; mode: ImportMode }
  | { kind: 'done'; message: string };

function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

const count = (n: number, one: string, many: string): string => (n === 1 ? t(one) : t(many, { n }));

export function BackupCard({
  env,
  settings,
  sites,
  onSaved,
}: {
  env: OptionsEnv;
  settings: Settings;
  sites: SiteMemory;
  onSaved: () => void;
}) {
  const [state, setState] = useState<ImportState>({ kind: 'idle' });
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState<'done' | 'failed' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const exportNow = (): void => {
    const now = new Date(env.now());
    env.download(exportFileName(now), serializeExport(buildExport(settings, sites, now)));
  };

  const onFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    let text: string;
    try {
      text = await readText(file);
    } catch {
      setState({
        kind: 'error',
        fileName: file.name,
        errors: [t("That file couldn't be read. Try exporting it again.")],
      });
      return;
    }
    const result = parseImport(text, env.now());
    if (result.ok) setState({ kind: 'confirm', fileName: file.name, data: result.data, mode: 'merge' });
    else setState({ kind: 'error', fileName: file.name, errors: result.errors });
  };

  const confirmImport = async (): Promise<void> => {
    if (state.kind !== 'confirm') return;
    const next = applyImport(settings, sites, state.data, state.mode);
    try {
      await env.settings.replace(next.settings);
      await env.sites.replace(next.sites);
    } catch {
      setState({
        kind: 'error',
        fileName: state.fileName,
        errors: [t("The browser couldn't save it. There may be too little storage space left.")],
      });
      return;
    }
    onSaved();
    setState({
      kind: 'done',
      message:
        state.mode === 'replace'
          ? t('Imported. Your settings were replaced with the backup.')
          : t('Imported. The backup was merged into your current settings.'),
    });
  };

  const doReset = async (): Promise<void> => {
    setConfirmReset(false);
    try {
      await env.settings.reset();
      // A factory reset shouldn't replay the first-run welcome or say FillWink was just updated.
      await env.settings.update((s) => {
        s.onboarded = true;
        s.lastSeenVersion = settings.lastSeenVersion;
      });
    } catch {
      setResetDone('failed');
      return;
    }
    setResetDone('done');
    setState({ kind: 'idle' });
    onSaved();
  };

  const confirm = state.kind === 'confirm' ? state : null;
  const s = confirm?.data.summary;

  return (
    <>
      <Card
        id="backup"
        title="Import & export"
        description="Save your settings, saved values and profiles to a JSON file, or load them on another browser. The file stays on your device. Passwords inside profiles are stored as plain text, so keep the file private."
      >
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={exportNow}>
            {t('Export backup')}
          </Button>
          <Button onClick={() => fileRef.current?.click()}>{t('Import backup…')}</Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label={t('Choose a backup file to import')}
            tabIndex={-1}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {state.kind === 'error' && (
          <div
            role="alert"
            className="mt-4 rounded-control border border-danger/40 bg-danger-soft p-3.5"
            data-testid="import-error"
          >
            <p className="m-0 flex items-center gap-1.5 text-[13px] font-semibold text-danger">
              <AlertIcon size={14} />
              {t("Couldn't import “{name}”. Nothing was changed.", { name: state.fileName })}
            </p>
            <ul className="m-0 mt-2 list-disc space-y-1 pl-5 text-xs text-ink">
              {state.errors.map((e, i) => (
                <li key={i}>{t(e)}</li>
              ))}
            </ul>
          </div>
        )}
        {state.kind === 'done' && (
          <p role="status" className="m-0 mt-4 flex items-center gap-1.5 text-[13px] text-success">
            <CheckIcon size={14} />
            {state.message}
          </p>
        )}
      </Card>

      <Card
        id="reset"
        danger
        title="Reset everything"
        description="Delete all saved values, profiles, site rules, remembered type choices and learned field wording from this browser and restore the defaults."
      >
        <Button variant="danger" onClick={() => setConfirmReset(true)}>
          {t('Reset all settings…')}
        </Button>
        {resetDone === 'failed' && (
          <p role="alert" className="m-0 mt-3 flex items-center gap-1.5 text-[13px] text-danger">
            <AlertIcon size={14} />
            {t("Couldn't reset everything. Try again.")}
          </p>
        )}
        {resetDone === 'done' && (
          <p role="status" className="m-0 mt-3 flex items-center gap-1.5 text-[13px] text-success">
            <CheckIcon size={14} />
            {t('Everything was reset to the defaults.')}
          </p>
        )}
      </Card>

      <Dialog wide open={confirm !== null} onClose={() => setState({ kind: 'idle' })} title={t('Import this backup?')}>
        {confirm && s && (
          <>
            <p className="m-0 mt-2 text-[13px] text-muted">
              {t('“{name}” contains {list}.', {
                name: confirm.fileName,
                list: [
                  count(s.profiles, '1 profile', '{n} profiles'),
                  ...(s.customFields > 0
                    ? [count(s.customFields, '1 field of your own', '{n} fields of your own')]
                    : []),
                  count(s.customValues, '1 saved value', '{n} saved values'),
                  count(s.siteChoices, '1 remembered type choice', '{n} remembered type choices'),
                  count(s.blockedSites + s.allowedSites, '1 site rule', '{n} site rules'),
                ].join(', '),
              })}
            </p>
            {confirm.data.warnings.map((w) => (
              <p key={w} className="m-0 mt-2 text-xs text-warn">
                {t(w)}
              </p>
            ))}
            <fieldset className="m-0 mt-4 space-y-2 border-0 p-0">
              <legend className="sr-only">{t('How to import')}</legend>
              {(
                [
                  [
                    'merge',
                    'Merge into my settings',
                    'Keeps everything you have and adds the backup’s values, profiles and rules.',
                  ],
                  [
                    'replace',
                    'Replace my settings',
                    'Overwrites your current settings, saved values, profiles and rules with the backup.',
                  ],
                ] as const
              ).map(([value, title, desc]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer gap-3 rounded-control border p-3 ${confirm.mode === value ? 'border-accent bg-accent-soft' : 'border-line'}`}
                >
                  <input
                    type="radio"
                    name="import-mode"
                    value={value}
                    checked={confirm.mode === value}
                    onChange={() => setState({ ...confirm, mode: value })}
                    className="mt-0.5 [accent-color:var(--dd-accent)]"
                  />
                  <span>
                    <span className="block text-[13px] font-medium">{t(title)}</span>
                    <span className="block text-xs text-muted">{t(desc)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {confirm.mode === 'replace' && (
              <p className="m-0 mt-3 text-xs text-warn">
                {t("This can't be undone. Export a backup first if you want to keep your current settings.")}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={() => setState({ kind: 'idle' })}>{t('Cancel')}</Button>
              <Button variant={confirm.mode === 'replace' ? 'danger' : 'primary'} onClick={() => void confirmImport()}>
                {confirm.mode === 'replace' ? t('Replace and import') : t('Merge and import')}
              </Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog open={confirmReset} onClose={() => setConfirmReset(false)} title={t('Reset all settings?')}>
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-muted">
          {t(
            "This deletes all your saved values, profiles, site rules, remembered type choices and learned field wording on this device. It can't be undone.",
          )}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirmReset(false)}>{t('Cancel')}</Button>
          <Button variant="danger" onClick={() => void doReset()}>
            {t('Reset everything')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
