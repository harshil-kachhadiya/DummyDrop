import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { t } from '../i18n';

/** A titled settings card; `id` doubles as the in-page anchor. */
export function Card({
  id,
  title,
  description,
  children,
  danger = false,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`scroll-mt-6 rounded-card border bg-bg p-5 ${danger ? 'border-danger/40' : 'border-line'}`}
    >
      <h2 id={`${id}-title`} className="m-0 text-[15px] font-semibold">
        {t(title)}
      </h2>
      {description && <p className="m-0 mt-1 max-w-[560px] text-[13px] leading-relaxed text-muted">{t(description)}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Label + control + hint + error, wired together for screen readers. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
        {t(label)}
      </label>
      {children({
        id,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(error ? { 'aria-invalid': true } : {}),
      })}
      {hint && !error && (
        <p id={hintId} className="m-0 mt-1 text-xs text-muted">
          {t(hint)}
        </p>
      )}
      {error && (
        <p id={errId} role="alert" className="m-0 mt-1 text-xs text-danger">
          {t(error)}
        </p>
      )}
    </div>
  );
}

export function TextInput({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`h-9 w-full rounded-control border border-line bg-bg px-3 text-[13px] placeholder:text-muted/70 aria-[invalid=true]:border-danger ${className}`}
      {...rest}
    />
  );
}

export function SelectInput({ className = '', children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`h-9 w-full rounded-control border border-line bg-bg px-2.5 text-[13px] ${className}`} {...rest}>
      {children}
    </select>
  );
}

/** Radio group rendered as a segmented control (native radios, so keyboard + screen readers just work). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  name,
  compact = false,
  disabled = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  name: string;
  compact?: boolean;
  disabled?: boolean;
}) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="sr-only">{t(label)}</legend>
      <div className="inline-flex rounded-control border border-line bg-surface p-0.5">
        {options.map((o) => (
          <label key={o.value} className={`relative ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              disabled={disabled}
              onChange={() => onChange(o.value)}
              className="peer sr-only"
            />
            <span
              className={`block rounded-[6px] text-center font-medium text-muted transition-colors duration-150 peer-checked:bg-bg peer-checked:text-ink peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-accent ${compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-[13px]'}`}
            >
              {t(o.label)}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'warn' }) {
  const color =
    tone === 'accent'
      ? 'bg-accent-soft text-accent-text'
      : tone === 'warn'
        ? 'bg-warn-soft text-warn'
        : 'bg-surface-2 text-muted';
  return (
    <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${color}`}>
      {children}
    </span>
  );
}
