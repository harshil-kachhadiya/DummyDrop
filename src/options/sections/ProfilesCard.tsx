import { t as tr } from '../../i18n';
import { useId, useState } from 'react';
import { FIELD_EXAMPLES, FIELD_LABELS } from '../../core/fieldTypes';
import { generateIdentity, Rng, validateCustomValue, type ValidationContext } from '../../core/generators';
import { generatorOptions, PROFILE_TYPES, randomSeed, recordedKeyLabel } from '../../core/app';
import { splitRecordedKey, uniqueProfileName, type Profile, type Settings } from '../../core/storage';
import type { FieldType } from '../../core/types';
import { Card, Chip, Field, TextInput } from '../../ui/form';
import { Button, Dialog } from '../../ui/primitives';
import type { SaveFn } from '../types';

const MAX_PROFILES = 100;

const uniqueName = (base: string, profiles: Profile[]): string =>
  uniqueProfileName(base, new Set(profiles.map((p) => p.name.toLowerCase())));

/** Validate a profile name; returns an error message or null. */
function nameError(name: string, profiles: Profile[], selfId: string | null): string | null {
  const t = name.trim();
  if (t === '') return 'Give the profile a name.';
  if (t.length > 80) return 'Keep the name under 80 characters.';
  if (profiles.some((p) => p.id !== selfId && p.name.toLowerCase() === t.toLowerCase())) {
    return 'Another profile already has this name.';
  }
  return null;
}

/** One value of a profile. Edits are checked as you type and saved on blur or Enter. */
function ProfileValueInput({
  type,
  value,
  ctx,
  onCommit,
}: {
  type: FieldType;
  value: string;
  ctx: ValidationContext;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const check = draft !== null && draft.trim() !== '' ? validateCustomValue(type, draft, ctx) : null;
  const error = check && !check.valid ? check.message : null;

  const commit = (): void => {
    if (draft === null) return;
    const t = draft.trim();
    if (t === '') {
      onCommit('');
      setDraft(null);
    } else if (validateCustomValue(type, t, ctx).valid) {
      onCommit(t);
      setDraft(null);
    }
    // Invalid: keep the draft on screen with its message; nothing is saved.
  };

  return (
    <Field label={FIELD_LABELS[type]} error={error}>
      {(p) => (
        <TextInput
          {...p}
          value={shown}
          placeholder={tr('e.g. {example}', { example: FIELD_EXAMPLES[type] ?? '' })}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
        />
      )}
    </Field>
  );
}

export function ProfilesCard({ settings, save, now }: { settings: Settings; save: SaveFn; now: number }) {
  const { profiles } = settings;
  const [selectedId, setSelectedId] = useState<string | null>(settings.activeProfileId ?? profiles[0]?.id ?? null);
  const selected = profiles.find((p) => p.id === selectedId) ?? profiles[0] ?? null;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const listId = useId();
  const ctx: ValidationContext = { locale: settings.locale, password: settings.password, now };

  const create = (): void => {
    const id = crypto.randomUUID();
    const name = uniqueName(tr('Profile {n}', { n: profiles.length + 1 }), profiles);
    save((s) => {
      s.profiles.push({ id, name, values: {}, recorded: {} });
      if (s.activeProfileId === null) s.activeProfileId = id;
    });
    setSelectedId(id);
  };

  const duplicate = (p: Profile): void => {
    const id = crypto.randomUUID();
    const name = uniqueName(tr('{name} copy', { name: p.name }), profiles);
    save((s) => void s.profiles.push({ id, name, values: { ...p.values }, recorded: { ...p.recorded } }));
    setSelectedId(id);
  };

  const remove = (p: Profile): void => {
    const rest = profiles.filter((x) => x.id !== p.id);
    save((s) => {
      s.profiles = s.profiles.filter((x) => x.id !== p.id);
      if (s.activeProfileId === p.id) s.activeProfileId = null;
    });
    setSelectedId(rest[0]?.id ?? null);
    setConfirmDelete(false);
  };

  const removeRecorded = (p: Profile, fingerprint: string): void =>
    save((s) => {
      const target = s.profiles.find((x) => x.id === p.id);
      if (target) delete target.recorded[fingerprint];
    });

  const clearRecorded = (p: Profile): void =>
    save((s) => {
      const target = s.profiles.find((x) => x.id === p.id);
      if (target) target.recorded = {};
    });

  const setValue = (p: Profile, type: FieldType, v: string): void =>
    save((s) => {
      const target = s.profiles.find((x) => x.id === p.id);
      if (!target) return;
      if (v === '') delete target.values[type];
      else target.values[type] = v;
    });

  const fillEmpty = (p: Profile): void => {
    const identity = generateIdentity(new Rng(randomSeed()), generatorOptions(settings, now));
    save((s) => {
      const target = s.profiles.find((x) => x.id === p.id);
      if (!target) return;
      for (const t of PROFILE_TYPES) if (!target.values[t]) target.values[t] = identity.values[t];
    });
  };

  const commitRename = (p: Profile, name: string): void => {
    const err = nameError(name, profiles, p.id);
    if (err) {
      setRenameError(err);
      return;
    }
    save((s) => {
      const target = s.profiles.find((x) => x.id === p.id);
      if (target) target.name = name.trim();
    });
    setRenaming(null);
    setRenameError(null);
  };

  return (
    <Card
      id="profiles"
      title="Profiles"
      description="A profile is a complete identity (name, email, phone, address and more). The active profile is used by “Fill profile” in the popup and by the fill-all shortcut. Fields left empty get dummy data."
    >
      <div className="grid gap-5 md:grid-cols-[220px_1fr]">
        <div>
          <ul id={listId} className="m-0 mb-3 list-none space-y-1 p-0" aria-label={tr('Profiles')}>
            {profiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={selected?.id === p.id ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(p.id);
                    setRenaming(null);
                    setRenameError(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-[13px] transition-colors duration-150 ${
                    selected?.id === p.id ? 'bg-accent-soft font-medium text-accent-text' : 'hover:bg-surface-2'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {settings.activeProfileId === p.id && <Chip tone="accent">{tr('Active')}</Chip>}
                </button>
              </li>
            ))}
          </ul>
          <Button onClick={create} disabled={profiles.length >= MAX_PROFILES}>
            {tr('New profile')}
          </Button>
        </div>

        {selected ? (
          <div key={selected.id}>
            <div className="mb-4 flex flex-wrap items-end gap-2">
              {renaming === selected.id ? (
                <form
                  className="flex items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitRename(selected, String(new FormData(e.currentTarget).get('name') ?? ''));
                  }}
                >
                  <Field label="Profile name" error={renameError}>
                    {(p) => <TextInput {...p} name="name" defaultValue={selected.name} autoFocus maxLength={80} />}
                  </Field>
                  <Button type="submit" variant="primary">
                    {tr('Save name')}
                  </Button>
                  <Button
                    onClick={() => {
                      setRenaming(null);
                      setRenameError(null);
                    }}
                  >
                    {tr('Cancel')}
                  </Button>
                </form>
              ) : (
                <>
                  <h3 className="m-0 mr-auto text-sm font-semibold">{selected.name}</h3>
                  <Button size="sm" onClick={() => setRenaming(selected.id)}>
                    {tr('Rename')}
                  </Button>
                  <Button size="sm" onClick={() => duplicate(selected)}>
                    {tr('Duplicate')}
                  </Button>
                  <Button size="sm" onClick={() => setConfirmDelete(true)}>
                    {tr('Delete')}
                  </Button>
                </>
              )}
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="h-4 w-4 [accent-color:var(--dd-accent)]"
                  checked={settings.activeProfileId === selected.id}
                  onChange={(e) => {
                    const active = e.target.checked ? selected.id : null;
                    save((s) => void (s.activeProfileId = active));
                  }}
                />
                {tr('Use as the active profile')}
              </label>
              <Button size="sm" onClick={() => fillEmpty(selected)}>
                {tr('Fill empty fields with a sample identity')}
              </Button>
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-control border border-line bg-surface px-3 py-2 text-[13px]">
              <span>
                <strong>{Object.keys(selected.recorded).length}</strong>{' '}
                {Object.keys(selected.recorded).length === 1 ? tr('recorded value') : tr('recorded values')}
              </span>
              <span className="min-w-0 flex-1 text-xs text-muted">
                {tr(
                  'Saved with Record in the side panel or floating window, and filled back into the same fields on the same site. Passwords and card details are never recorded.',
                )}
              </span>
              {Object.keys(selected.recorded).length > 0 && (
                <Button size="sm" onClick={() => clearRecorded(selected)}>
                  {tr('Clear recorded values')}
                </Button>
              )}
            </div>
            {Object.keys(selected.recorded).length > 0 && (
              <details className="mb-4 rounded-control border border-line bg-bg px-3 py-2 text-[13px]">
                <summary className="cursor-pointer font-medium">{tr('Show the recorded key and value pairs')}</summary>
                <ul className="m-0 mt-2 list-none space-y-1 p-0" aria-label={tr('Recorded values')}>
                  {Object.entries(selected.recorded)
                    .sort(([a], [b]) => recordedKeyLabel(a).localeCompare(recordedKeyLabel(b)))
                    .map(([fp, value]) => (
                      <li key={fp} className="flex items-center gap-2">
                        <span className="w-40 shrink-0 truncate text-muted" title={fp}>
                          {recordedKeyLabel(fp)}
                        </span>
                        <span className="w-32 shrink-0 truncate text-xs text-muted">
                          {splitRecordedKey(fp).host ?? tr('site not known, record again')}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={value}>
                          {value}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={tr('Remove recorded {name}', { name: recordedKeyLabel(fp) })}
                          onClick={() => removeRecorded(selected, fp)}
                        >
                          {tr('Remove')}
                        </Button>
                      </li>
                    ))}
                </ul>
              </details>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              {PROFILE_TYPES.map((t) => (
                <ProfileValueInput
                  key={`${selected.id}-${t}`}
                  type={t}
                  value={selected.values[t] ?? ''}
                  ctx={ctx}
                  onCommit={(v) => setValue(selected, t, v)}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="grid place-items-center rounded-control border border-dashed border-line p-8 text-center">
            <div>
              <p className="m-0 text-[13px] font-medium">{tr('No profiles yet')}</p>
              <p className="m-0 mt-1 text-xs text-muted">
                {tr('Create one to fill a whole identity with a single click.')}
              </p>
            </div>
          </div>
        )}
      </div>

      <Dialog
        open={confirmDelete && selected !== null}
        onClose={() => setConfirmDelete(false)}
        title={tr('Delete this profile?')}
      >
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-muted">
          {tr("“{name}” and the values saved in it will be removed. This can't be undone.", {
            name: selected?.name ?? '',
          })}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirmDelete(false)}>{tr('Cancel')}</Button>
          <Button variant="danger" onClick={() => selected && remove(selected)}>
            {tr('Delete profile')}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}
