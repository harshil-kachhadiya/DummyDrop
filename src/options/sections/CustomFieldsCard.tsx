import { t } from '../../i18n';
import { useId, useState } from 'react';
import { FIELD_LABELS } from '../../core/fieldTypes';
import { cleanKeyword, CUSTOM_LIMITS, type CustomField, type Settings } from '../../core/storage';
import { XIcon } from '../../ui/icons';
import { Card, Chip, Field, Segmented, TextInput } from '../../ui/form';
import { Button, Dialog, IconButton } from '../../ui/primitives';
import type { SaveFn } from '../types';

const MODES: { value: CustomField['mode']; label: string }[] = [
  { value: 'mine', label: 'First value that fits' },
  { value: 'randomMine', label: 'Random value' },
];

const BUILT_IN_NAMES = new Set(Object.values(FIELD_LABELS).map((l) => l.toLowerCase()));
const L = CUSTOM_LIMITS;

/** Check a name against the limits and the other fields. Returns a message, or null when it is fine. */
function nameProblem(name: string, others: readonly CustomField[]): string | null {
  const n = name.trim();
  if (n === '') return 'Give the field a name.';
  if (n.length > L.nameLength) return `Use ${L.nameLength} characters or fewer.`;
  if (BUILT_IN_NAMES.has(n.toLowerCase())) return 'FillWink already has a built-in type with that name.';
  if (others.some((c) => c.name.toLowerCase() === n.toLowerCase())) return 'You already have a field with that name.';
  return null;
}

/** "emp id, employee number" -> clean keywords, or a message that says how to fix them. */
function parseKeywords(text: string): { ok: true; keywords: string[] } | { ok: false; message: string } {
  const keywords: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const k = cleanKeyword(part);
    if (k === '') continue;
    if (k.length < L.keywordMin)
      return { ok: false, message: `"${k}" is too short. Use at least ${L.keywordMin} letters.` };
    if (k.length > L.keywordLength)
      return { ok: false, message: `Keep each keyword under ${L.keywordLength} characters.` };
    if (!keywords.includes(k)) keywords.push(k);
  }
  if (keywords.length > L.keywords) return { ok: false, message: `Use at most ${L.keywords} keywords.` };
  return { ok: true, keywords };
}

const newId = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

/** A text box that saves when you leave it, and says what is wrong instead of saving something invalid. */
function CommitField({
  label,
  hint,
  value,
  onCommit,
}: {
  label: string;
  hint?: string;
  value: string;
  /** Returns a message when the text is not acceptable. */
  onCommit: (text: string) => string | null;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) return;
    const problem = onCommit(draft);
    if (problem) setError(problem);
    else {
      setError(null);
      setDraft(null);
    }
  };
  return (
    <Field label={label} {...(hint ? { hint } : {})} error={error}>
      {(p) => (
        <TextInput
          {...p}
          value={draft ?? value}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
          autoComplete="off"
          spellCheck={false}
        />
      )}
    </Field>
  );
}

/** The values of one field: free text, added one at a time, tried in the chosen order. */
function OwnValues({ field, save }: { field: CustomField; save: SaveFn }) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const errId = useId();
  const update = (values: string[]): void =>
    save((s) => void (s.customFields.find((c) => c.id === field.id)!.values = values));

  const add = (): void => {
    const v = draft.trim();
    if (v === '') return setError('Type a value first.');
    if (v.length > L.valueLength) return setError(`Use ${L.valueLength} characters or fewer.`);
    if (field.values.includes(v)) return setError('You already saved this value.');
    if (field.values.length >= L.values) return setError(`You can save up to ${L.values} values. Remove one first.`);
    update([...field.values, v]);
    setDraft('');
    setError(null);
  };

  return (
    <div>
      {field.values.length > 0 && (
        <ul
          className="m-0 mb-3 list-none space-y-1.5 p-0"
          aria-label={t('Saved values for {name}', { name: field.name })}
        >
          {field.values.map((v) => (
            <li key={v} className="flex items-center gap-2 rounded-control border border-line bg-bg px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate font-mono text-xs" title={v}>
                {v}
              </span>
              <IconButton
                label={t('Remove {name}', { name: v })}
                className="h-6 w-6"
                onClick={() => update(field.values.filter((x) => x !== v))}
              >
                <XIcon size={13} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <TextInput
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError(null);
          }}
          placeholder={t('Type a value')}
          aria-label={t('Add a value for {name}', { name: field.name })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit">{t('Add')}</Button>
      </form>
      {error && (
        <p id={errId} role="alert" className="m-0 mt-1.5 text-xs text-danger">
          {t(error)}
        </p>
      )}
    </div>
  );
}

/** Field types you make up (Employee ID, Policy number...): what identifies them, and what to fill. */
export function CustomFieldsCard({
  settings,
  save,
  onDelete,
}: {
  settings: Settings;
  save: SaveFn;
  /** The field is gone: forget where it was chosen. */
  onDelete?: (id: string) => void;
}) {
  const fields = settings.customFields;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [kwError, setKwError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<CustomField | null>(null);

  const toggle = (id: string): void =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const create = (): void => {
    const problem = nameProblem(name, fields);
    const kw = parseKeywords(keywords);
    setNameError(problem);
    setKwError(kw.ok ? null : kw.message);
    if (problem || !kw.ok) return;
    if (fields.length >= L.fields) return setNameError(`You can have up to ${L.fields} fields. Remove one first.`);
    const id = newId();
    save((s) => void s.customFields.push({ id, name: name.trim(), keywords: kw.keywords, values: [], mode: 'mine' }));
    setName('');
    setKeywords('');
    setOpen((prev) => new Set(prev).add(id));
  };

  const edit = (id: string, change: (f: CustomField) => void): void =>
    save((s) => {
      const f = s.customFields.find((c) => c.id === id);
      if (f) change(f);
    });

  return (
    <Card
      id="custom"
      title="Your own fields"
      description="Add a field type of your own, such as Employee ID or Policy number. Say which words identify it (matched against a field's label and name) and give it your values. FillWink then fills every field that matches, and you can also pick it from the type menu of any field."
    >
      {fields.length === 0 ? (
        <p className="m-0 mb-4 text-xs text-muted">{t('No fields of your own yet. Add one below.')}</p>
      ) : (
        <ul className="m-0 mb-5 list-none divide-y divide-line overflow-hidden rounded-control border border-line p-0">
          {fields.map((f) => {
            const expanded = open.has(f.id);
            const panelId = `custom-panel-${f.id}`;
            return (
              <li key={f.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => toggle(f.id)}
                  className="flex w-full items-center gap-3 bg-bg px-4 py-2.5 text-left transition-colors duration-150 hover:bg-surface"
                >
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{f.name}</span>
                  <Chip>{t('{n} saved', { n: f.values.length })}</Chip>
                  <Chip tone={f.keywords.length > 0 ? 'accent' : 'neutral'}>
                    {f.keywords.length === 1 ? t('1 keyword') : t('{n} keywords', { n: f.keywords.length })}
                  </Chip>
                  <span
                    aria-hidden="true"
                    className={`text-muted transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                  >
                    ›
                  </span>
                </button>
                {expanded && (
                  <div
                    id={panelId}
                    role="region"
                    aria-label={t('{name} settings', { name: f.name })}
                    className="space-y-4 bg-surface px-4 py-4"
                  >
                    <CommitField
                      label="Name"
                      value={f.name}
                      onCommit={(text) => {
                        const problem = nameProblem(
                          text,
                          fields.filter((c) => c.id !== f.id),
                        );
                        if (problem) return problem;
                        edit(f.id, (x) => void (x.name = text.trim()));
                        return null;
                      }}
                    />
                    <CommitField
                      label="Keywords"
                      hint="Separate with commas. A field whose label or name contains one of these words is filled with your values."
                      value={f.keywords.join(', ')}
                      onCommit={(text) => {
                        const kw = parseKeywords(text);
                        if (!kw.ok) return kw.message;
                        edit(f.id, (x) => void (x.keywords = kw.keywords));
                        return null;
                      }}
                    />
                    <Segmented
                      name={`custom-mode-${f.id}`}
                      label={t('Which value to use for {name}', { name: f.name })}
                      value={f.mode}
                      options={MODES}
                      compact
                      onChange={(m) => edit(f.id, (x) => void (x.mode = m))}
                    />
                    <OwnValues field={f} save={save} />
                    {f.values.length === 0 && (
                      <p className="m-0 text-xs text-muted">
                        {t('With no saved values, a matching field is skipped and says why.')}
                      </p>
                    )}
                    <div>
                      <Button variant="danger" onClick={() => setRemoving(f)}>
                        {t('Delete this field…')}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="grid max-w-[620px] gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-start"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Field label="New field name" error={nameError}>
          {(p) => (
            <TextInput
              {...p}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder={t('Employee ID')}
              autoComplete="off"
            />
          )}
        </Field>
        <Field label="Keywords (optional)" error={kwError}>
          {(p) => (
            <TextInput
              {...p}
              value={keywords}
              onChange={(e) => {
                setKeywords(e.target.value);
                if (kwError) setKwError(null);
              }}
              placeholder={t('emp id, employee number')}
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        <Button type="submit" className="sm:mt-[22px]">
          {t('Add field')}
        </Button>
      </form>

      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title={t('Delete this field?')}>
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-muted">
          {t('“{name}” and its saved values will be deleted. Fields that used it go back to normal detection.', {
            name: removing?.name ?? '',
          })}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setRemoving(null)}>{t('Cancel')}</Button>
          <Button
            variant="danger"
            onClick={() => {
              const id = removing?.id;
              if (id) {
                save((s) => void (s.customFields = s.customFields.filter((c) => c.id !== id)));
                onDelete?.(id);
              }
              setRemoving(null);
            }}
          >
            {t('Delete field')}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}
