import type { Notice as NoticeKind } from '../core/app';
import { t } from '../i18n';
import { Button } from '../ui/primitives';

/** A small, dismissible strip under the header: what changed in this version, or a one-time review prompt. */
export function Notice({
  kind,
  version,
  onPrimary,
  onDismiss,
}: {
  kind: NoticeKind;
  version: string;
  onPrimary: () => void;
  onDismiss: () => void;
}) {
  const whatsNew = kind === 'whatsNew';
  return (
    <section
      role="region"
      aria-label={whatsNew ? t('What is new') : t('Leave a review')}
      data-testid="notice"
      className="flex shrink-0 items-center gap-2 border-b border-line bg-accent-soft px-4 py-2 text-[12px] text-accent-text"
    >
      <p className="m-0 min-w-0 flex-1 leading-snug">
        {whatsNew
          ? t('DummyDrop was updated to {version}.', { version })
          : t('Enjoying DummyDrop? A short review helps other testers find it.')}
      </p>
      <Button size="sm" variant="primary" onClick={onPrimary}>
        {whatsNew ? t("See what's new") : t('Leave a review')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onDismiss}>
        {whatsNew ? t('Dismiss') : t('Not now')}
      </Button>
    </section>
  );
}
