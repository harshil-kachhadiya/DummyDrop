import { AlertIcon } from '../ui/icons';
import { t } from '../i18n';
import { Button } from '../ui/primitives';

const host = (origin: string): string => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

/**
 * Some fields live in iframes served by other sites (payment widgets, embedded
 * forms). Chrome only lets DummyDrop into those frames with the user's say-so,
 * granted per site and only when this button is clicked.
 */
export function FrameAccessNotice({
  origins,
  denied,
  onAllow,
  compact = false,
}: {
  origins: string[];
  denied: boolean;
  onAllow: () => void;
  compact?: boolean;
}) {
  const names = origins.map(host);
  const shown =
    names.length > 2
      ? t('{sites} +{n} more', { sites: names.slice(0, 2).join(', '), n: names.length - 2 })
      : names.join(', ');
  return (
    <div
      data-testid="frame-access"
      className={`flex items-start gap-2.5 rounded-control border border-line bg-warn-soft p-3 ${compact ? '' : 'mx-4 my-3'}`}
    >
      <span className="mt-0.5 text-warn">
        <AlertIcon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-xs font-semibold text-ink">{t('Some fields are inside frames from other sites')}</p>
        <p className="m-0 mt-0.5 text-xs leading-snug text-muted">
          {shown}. {t('Chrome only lets DummyDrop look inside with your permission, for these sites only.')}
        </p>
        {denied && (
          <p role="alert" className="m-0 mt-1 text-xs text-warn">
            {t("Access wasn't granted, so those fields stay hidden.")}
          </p>
        )}
      </div>
      <Button size="sm" onClick={onAllow}>
        {t('Allow access')}
      </Button>
    </div>
  );
}
