import type { Notice as NoticeKind } from '../core/app';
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
      aria-label={whatsNew ? 'What is new' : 'Leave a review'}
      data-testid="notice"
      className="flex shrink-0 items-center gap-2 border-b border-line bg-accent-soft px-4 py-2 text-[12px] text-accent-text"
    >
      <p className="m-0 min-w-0 flex-1 leading-snug">
        {whatsNew
          ? `DummyDrop was updated to ${version}.`
          : 'Enjoying DummyDrop? A short review helps other testers find it.'}
      </p>
      <Button size="sm" variant="primary" onClick={onPrimary}>
        {whatsNew ? "See what's new" : 'Leave a review'}
      </Button>
      <Button size="sm" variant="ghost" onClick={onDismiss}>
        {whatsNew ? 'Dismiss' : 'Not now'}
      </Button>
    </section>
  );
}
