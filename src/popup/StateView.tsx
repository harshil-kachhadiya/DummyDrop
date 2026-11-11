import type { ReactNode } from 'react';
import { t } from '../i18n';

/** Full-height friendly message used for empty, restricted, blocked and error states. */
export function StateView({
  icon,
  title,
  message,
  children,
  tone = 'neutral',
}: {
  icon: ReactNode;
  title: string;
  message: string;
  children?: ReactNode;
  tone?: 'neutral' | 'warn' | 'danger';
}) {
  const color =
    tone === 'danger'
      ? 'bg-danger-soft text-danger'
      : tone === 'warn'
        ? 'bg-warn-soft text-warn'
        : 'bg-accent-soft text-accent-text';
  return (
    <div
      className="anim-fade flex h-full flex-col items-center justify-center px-8 text-center"
      data-testid="state-view"
    >
      <span className={`mb-4 grid h-12 w-12 place-items-center rounded-full ${color}`}>{icon}</span>
      <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
      <p className="m-0 mt-1.5 max-w-[280px] text-[13px] leading-relaxed text-muted">{message}</p>
      {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export function ScanSkeleton() {
  return (
    <div role="status" aria-label={t('Scanning page for fields')} className="px-4 pt-2" data-testid="scanning">
      <span className="sr-only">{t('Scanning page for fields…')}</span>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-2.5 border-b border-line py-3" aria-hidden="true">
          <div className="skeleton h-4 w-4 rounded" />
          <div className="flex-1 space-y-1.5">
            <div className="skeleton h-3 rounded" style={{ width: `${55 + ((i * 13) % 30)}%` }} />
            <div className="skeleton h-2.5 w-1/3 rounded" />
          </div>
          <div className="skeleton h-7 w-20 rounded-md" />
        </div>
      ))}
    </div>
  );
}
