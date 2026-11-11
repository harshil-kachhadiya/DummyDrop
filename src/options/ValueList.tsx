import { t } from '../i18n';
import { useId, useState } from 'react';
import { FIELD_EXAMPLES, FIELD_LABELS } from '../core/fieldTypes';
import { defaultDateOrder, validateCustomValue, type ValidationContext } from '../core/generators';
import { MAX_VALUES_PER_TYPE } from '../core/storage';
import type { FieldType } from '../core/types';
import { AlertIcon, XIcon } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { TextInput } from '../ui/form';

/**
 * The saved values for one field type: add (validated, with a message that says
 * how to fix it), review, remove. Existing values are re-checked against the
 * current locale/rules, so a value that stopped being valid is flagged.
 */
export function ValueList({
  type,
  values,
  ctx,
  onChange,
}: {
  type: FieldType;
  values: string[];
  ctx: ValidationContext;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const errId = useId();
  const label = t(FIELD_LABELS[type]).toLowerCase();
  const isDate = type === 'dob' || type === 'currentDate';
  const dateExample = defaultDateOrder(ctx.locale) === 'MDY' ? '07/21/1994' : '21/07/1994';

  const add = (): void => {
    const value = draft.trim();
    if (value === '') {
      setError(t('Type a {label} value first.', { label }));
      return;
    }
    const result = validateCustomValue(type, value, ctx);
    if (!result.valid) {
      setError(t(result.message));
      return;
    }
    if (values.includes(value)) {
      setError(t('You already saved this value.'));
      return;
    }
    if (values.length >= MAX_VALUES_PER_TYPE) {
      setError(t('You can save up to {max} values per type. Remove one first.', { max: MAX_VALUES_PER_TYPE }));
      return;
    }
    onChange([...values, value]);
    setDraft('');
    setError(null);
  };

  return (
    <div>
      {values.length > 0 && (
        <ul className="m-0 mb-3 list-none space-y-1.5 p-0" aria-label={t('Saved {label} values', { label })}>
          {values.map((v) => {
            const check = validateCustomValue(type, v, ctx);
            return (
              <li key={v} className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={v}>
                  {type === 'password' ? '•'.repeat(Math.min(v.length, 16)) : v}
                </span>
                {!check.valid && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-warn" title={t(check.message)}>
                    <AlertIcon size={12} />
                    {t('No longer valid')}
                  </span>
                )}
                <IconButton
                  label={t('Remove {name}', { name: type === 'password' ? t('saved password') : v })}
                  className="h-6 w-6"
                  onClick={() => onChange(values.filter((x) => x !== v))}
                >
                  <XIcon size={13} />
                </IconButton>
              </li>
            );
          })}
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
          placeholder={t('e.g. {example}', { example: isDate ? dateExample : (FIELD_EXAMPLES[type] ?? '') })}
          aria-label={t('Add a {label} value', { label })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit">{t('Add')}</Button>
      </form>
      {isDate && (
        <p className="m-0 mt-1.5 text-xs text-muted">
          {t(
            "Type it as {example} (or 1994-07-21). DummyDrop rewrites it to match each field's own format, such as DD/MM/YYYY, MM/DD/YYYY or a date picker.",
            { example: dateExample },
          )}
        </p>
      )}
      {error && (
        <p id={errId} role="alert" className="m-0 mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
