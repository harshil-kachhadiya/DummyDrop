import { memo, useEffect, useRef, useState } from 'react';
import { GROUP_LABELS } from '../core/extraFields';
import { FIELD_GROUPS, FIELD_LABELS, groupOf } from '../core/fieldTypes';
import type { TrackedField } from '../core/fill';
import type { CustomField } from '../core/storage';
import { customIdOf, FIELD_TYPES, isCustomChoice, type FieldChoice } from '../core/types';
import { t } from '../i18n';
import { CheckIcon, LockIcon } from '../ui/icons';

export interface RowOutcome {
  status: 'filled' | 'skipped';
  reason?: string;
}

interface Props {
  tf: TrackedField;
  checked: boolean;
  /** Type that will be used (manual/remembered choice, your own field by keyword, else detected). */
  type: FieldChoice;
  remembered: boolean;
  /** Recognised from wording you taught DummyDrop on other sites. */
  learned: boolean;
  customFields: readonly CustomField[];
  outcome: RowOutcome | undefined;
  hovered: boolean;
  onToggle: (key: string) => void;
  onTypeChange: (tf: TrackedField, type: FieldChoice) => void;
  onHover: (key: string | null) => void;
}

const SELECTABLE = FIELD_TYPES.filter((x) => x !== 'unknown');

/** The name shown for a type: built-in label, or the name of one of your own fields. */
function choiceLabel(type: FieldChoice, customFields: readonly CustomField[]): string {
  if (!isCustomChoice(type)) return t(FIELD_LABELS[type]);
  return customFields.find((c) => c.id === customIdOf(type))?.name ?? t('Removed field');
}

function level(confidence: number, type: FieldChoice): 0 | 1 | 2 | 3 {
  if (type === 'unknown') return 0;
  return confidence >= 0.8 ? 3 : confidence >= 0.62 ? 2 : 1;
}
const LEVEL_TEXT = ['Not recognised', 'Low confidence', 'Medium confidence', 'High confidence'] as const;

function Confidence({ value, type, manual }: { value: number; type: FieldChoice; manual: boolean }) {
  const lv = manual ? 3 : level(value, type);
  const text = t(manual ? 'Set by you' : LEVEL_TEXT[lv]);
  return (
    <span
      className="inline-flex items-end gap-[2px]"
      title={text}
      role="img"
      aria-label={t('Detection: {text}', { text })}
    >
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={`w-[3px] rounded-sm ${n <= lv ? 'bg-accent' : 'bg-line'}`}
          style={{ height: 4 + n * 3 }}
        />
      ))}
    </span>
  );
}

function kindMeta(tf: TrackedField): string {
  const { field } = tf;
  switch (field.kind) {
    case 'select':
      return t('Dropdown · {n} options', { n: field.options?.filter((o) => !o.placeholder).length ?? 0 });
    case 'radio':
      return t('Radio group · {n} options', { n: field.options?.length ?? 0 });
    case 'checkbox':
      return t('Checkbox');
    case 'textarea':
      return t('Text area');
    case 'contenteditable':
      return t('Rich text');
    default:
      return field.inputType === 'text' ? t('Text') : t(field.inputType.replace('-', ' '));
  }
}

function TypeControl({
  tf,
  type,
  customFields,
  onChange,
}: {
  tf: TrackedField;
  type: FieldChoice;
  customFields: readonly CustomField[];
  onChange: (t: FieldChoice) => void;
}) {
  const { field } = tf;
  const [editing, setEditing] = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (editing) selectRef.current?.focus();
  }, [editing]);

  // Radios and checkboxes have no data type: the engine picks sensibly.
  if (field.kind === 'radio' || field.kind === 'checkbox') {
    return <span className="rounded-md bg-surface-2 px-2 py-1 text-xs text-muted">{t('Auto')}</span>;
  }

  const unsure = field.detection.needsReview && type === field.detection.type;
  const suggestions = field.detection.alternatives
    .filter((a) => a.type !== 'unknown' && a.score >= 0.2)
    .slice(0, 3)
    .map((a) => a.type);

  if (unsure || editing) {
    return (
      <select
        ref={selectRef}
        aria-label={t('Type for {label}', { label: field.label })}
        value={type}
        onChange={(e) => {
          onChange(e.target.value as FieldChoice);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        className="h-7 w-[132px] rounded-md border border-line bg-bg px-1.5 text-xs"
      >
        <option value="unknown">{unsure && type === 'unknown' ? t('Choose type…') : t('Skip (no type)')}</option>
        {suggestions.length > 0 && (
          <optgroup label={t('Suggested')}>
            {suggestions.map((s) => (
              <option key={`s-${s}`} value={s}>
                {t(FIELD_LABELS[s])}
              </option>
            ))}
          </optgroup>
        )}
        {customFields.length > 0 && (
          <optgroup label={t('Your fields')}>
            {customFields.map((c) => (
              <option key={c.id} value={`custom:${c.id}`}>
                {c.name}
              </option>
            ))}
          </optgroup>
        )}
        {FIELD_GROUPS.map((g) => (
          <optgroup key={g} label={t(GROUP_LABELS[g])}>
            {SELECTABLE.filter((x) => groupOf(x) === g).map((x) => (
              <option key={x} value={x}>
                {t(FIELD_LABELS[x])}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={t('Type for {label}: {type}. Change', { label: field.label, type: choiceLabel(type, customFields) })}
      className="h-7 max-w-[132px] truncate rounded-md bg-accent-soft px-2 text-xs font-medium text-accent-text hover:brightness-95"
    >
      {choiceLabel(type, customFields)}
    </button>
  );
}

function FieldRowImpl({
  tf,
  checked,
  type,
  remembered,
  learned,
  customFields,
  outcome,
  hovered,
  onToggle,
  onTypeChange,
  onHover,
}: Props) {
  const { field, key } = tf;
  const rowRef = useRef<HTMLLIElement>(null);

  // Hovering the field on the page brings its row into view.
  useEffect(() => {
    if (hovered) rowRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [hovered]);

  const showMeter = field.kind !== 'radio' && field.kind !== 'checkbox';
  return (
    <li
      ref={rowRef}
      data-testid="field-row"
      data-key={key}
      onMouseEnter={() => onHover(key)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(key)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHover(null);
      }}
      className={`border-b border-line px-4 py-2.5 transition-colors duration-150 ${hovered ? 'bg-accent-soft' : ''}`}
    >
      <div className="flex items-center gap-2.5">
        <input
          type="checkbox"
          id={`row-${key}`}
          checked={checked}
          onChange={() => onToggle(key)}
          onKeyDown={(e) => {
            // Space is native; Enter should toggle too, like activating a row.
            if (e.key === 'Enter') {
              e.preventDefault();
              onToggle(key);
            }
          }}
          className="h-4 w-4 shrink-0 cursor-pointer [accent-color:var(--dd-accent)]"
        />
        <label htmlFor={`row-${key}`} className="min-w-0 flex-1 cursor-pointer">
          <span className="block truncate text-[13px] font-medium" title={field.label}>
            {field.label}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
            {showMeter && (
              <Confidence
                value={field.detection.confidence}
                type={type}
                manual={remembered || learned || type !== field.detection.type}
              />
            )}
            <span className="truncate">{kindMeta(tf)}</span>
            {field.risk && (
              <span
                className="inline-flex items-center gap-0.5 rounded bg-warn-soft px-1 text-warn"
                title={t('Looks like a real sign-in field. It is only filled if you tick it yourself')}
              >
                <LockIcon size={10} />
                {t('Sign-in')}
              </span>
            )}
            {field.skipGuess && (
              <span
                className="rounded bg-surface-2 px-1"
                title={
                  field.skipGuess === 'captcha'
                    ? t('A captcha: left alone. Tick it yourself to fill it')
                    : t('A search box: left alone by Fill all. Tick it yourself to fill it')
                }
              >
                {field.skipGuess === 'captcha' ? t('Captcha') : t('Search box')}
              </span>
            )}
            {field.hasValue && <span className="rounded bg-surface-2 px-1">{t('Has value')}</span>}
            {learned && (
              <span
                className="rounded bg-surface-2 px-1"
                title={t('Recognised from choices you made for the same wording on other sites')}
              >
                {t('Learned')}
              </span>
            )}
            {remembered && (
              <span className="rounded bg-surface-2 px-1" title={t('Your choice is remembered for this site')}>
                {t('Saved')}
              </span>
            )}
          </span>
        </label>
        <TypeControl tf={tf} type={type} customFields={customFields} onChange={(c) => onTypeChange(tf, c)} />
      </div>
      {outcome && (
        <p
          className={`ml-[26px] mt-1.5 flex items-start gap-1 text-[11px] leading-snug ${outcome.status === 'filled' ? 'text-success' : 'text-warn'}`}
        >
          {outcome.status === 'filled' ? <CheckIcon size={12} className="mt-px shrink-0" /> : null}
          <span>
            {outcome.status === 'filled'
              ? t('Filled')
              : t('Skipped: {reason}', { reason: t(outcome.reason ?? 'not filled') })}
          </span>
        </p>
      )}
    </li>
  );
}

export const FieldRow = memo(FieldRowImpl);
