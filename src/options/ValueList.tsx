import { useId, useState } from 'react';
import { FIELD_EXAMPLES, FIELD_LABELS } from '../core/fieldTypes';
import { validateCustomValue, type ValidationContext } from '../core/generators';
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
  const label = FIELD_LABELS[type].toLowerCase();

  const add = (): void => {
    const value = draft.trim();
    if (value === '') {
      setError(`Type a ${label} value first.`);
      return;
    }
    const result = validateCustomValue(type, value, ctx);
    if (!result.valid) {
      setError(result.message);
      return;
    }
    if (values.includes(value)) {
      setError('You already saved this value.');
      return;
    }
    if (values.length >= MAX_VALUES_PER_TYPE) {
      setError(`You can save up to ${MAX_VALUES_PER_TYPE} values per type. Remove one first.`);
      return;
    }
    onChange([...values, value]);
    setDraft('');
    setError(null);
  };

  return (
    <div>
      {values.length > 0 && (
        <ul className="m-0 mb-3 list-none space-y-1.5 p-0" aria-label={`Saved ${label} values`}>
          {values.map((v) => {
            const check = validateCustomValue(type, v, ctx);
            return (
              <li key={v} className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={v}>
                  {type === 'password' ? '•'.repeat(Math.min(v.length, 16)) : v}
                </span>
                {!check.valid && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-warn" title={check.message}>
                    <AlertIcon size={12} />
                    No longer valid
                  </span>
                )}
                <IconButton
                  label={`Remove ${type === 'password' ? 'saved password' : v}`}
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
          placeholder={`e.g. ${FIELD_EXAMPLES[type] ?? ''}`}
          aria-label={`Add a ${label} value`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit">Add</Button>
      </form>
      {error && (
        <p id={errId} role="alert" className="m-0 mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
