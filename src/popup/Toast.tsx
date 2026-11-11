import { useEffect, useState } from 'react';
import type { FillSummary } from '../core/fill';
import { t as tr } from '../i18n';
import { AlertIcon, CheckIcon, XIcon } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';

export interface ToastData {
  id: number;
  tone: FillSummary['tone'] | 'info';
  headline: string;
  detail?: string;
  /** Show an Undo action. */
  undo?: boolean;
}

const AUTO_DISMISS_MS = 8000;

/** Result toast with a count and an Undo action; pauses while hovered or focused. */
export function Toast({ toast, onUndo, onDismiss }: { toast: ToastData; onUndo: () => void; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [paused, onDismiss, toast.id]);

  const good = toast.tone === 'success' || toast.tone === 'info';
  return (
    <div
      role="status"
      data-testid="toast"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="anim-up absolute inset-x-3 bottom-[118px] z-10 flex items-start gap-2.5 rounded-card border border-line bg-bg p-3 shadow-[var(--dd-shadow)]"
    >
      <span
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${good ? 'bg-success-soft text-success' : 'bg-warn-soft text-warn'}`}
      >
        {good ? <CheckIcon size={12} /> : <AlertIcon size={12} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[13px] font-semibold">{toast.headline}</p>
        {toast.detail && <p className="m-0 mt-0.5 text-xs text-muted">{toast.detail}</p>}
      </div>
      {toast.undo && (
        <Button size="sm" variant="secondary" onClick={onUndo}>
          {tr('Undo')}
        </Button>
      )}
      <IconButton label={tr('Dismiss')} className="-mr-1 -mt-1 h-6 w-6" onClick={onDismiss}>
        <XIcon size={14} />
      </IconButton>
    </div>
  );
}
