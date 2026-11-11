import { useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { AnimatedLogo } from '../ui/AnimatedLogo';
import { CursorIcon, ScanIcon, ShieldIcon } from '../ui/icons';
import { Button } from '../ui/primitives';

const STEPS: { icon: ReactNode; title: string; body: string }[] = [
  {
    icon: <ScanIcon size={26} />,
    title: 'Find every field',
    body: 'Open DummyDrop on any page. It scans forms, iframes and shadow DOM, and keeps watching for forms that appear later.',
  },
  {
    icon: <CursorIcon size={26} />,
    title: 'You choose what gets filled',
    body: 'Tick the fields you want. Hover a row to see the field on the page. Only ticked fields are touched, and Undo restores everything.',
  },
  {
    icon: <ShieldIcon size={26} />,
    title: 'Private by design',
    body: 'Nothing leaves your browser: no account, no analytics, no network calls. Your settings stay on this device.',
  },
];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const s = STEPS[step] as (typeof STEPS)[number];
  const last = step === STEPS.length - 1;
  return (
    <section aria-label={t('Welcome to DummyDrop')} className="flex h-full flex-col" data-testid="onboarding">
      <div className="flex justify-end px-4 pt-3">
        <Button variant="ghost" size="sm" onClick={onDone}>
          {t('Skip')}
        </Button>
      </div>
      <div key={step} className="anim-fade flex flex-1 flex-col items-center justify-center px-9 text-center">
        {step === 0 ? (
          <>
            <div className="mb-3">
              <AnimatedLogo size={92} mode="loop" />
            </div>
            <p className="m-0 mb-1 text-xs font-semibold uppercase tracking-wider text-accent-text">
              {t('Welcome to DummyDrop')}
            </p>
          </>
        ) : (
          <span className="mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-accent-soft text-accent-text">
            {s.icon}
          </span>
        )}
        <h1 className="m-0 text-lg font-semibold">{t(s.title)}</h1>
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-muted">{t(s.body)}</p>
      </div>
      <div className="flex items-center justify-between px-4 pb-4">
        <div
          className="flex gap-1.5"
          role="group"
          aria-label={t('Step {n} of {total}', { n: step + 1, total: STEPS.length })}
        >
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all duration-150 ${i === step ? 'w-5 bg-accent' : 'w-1.5 bg-line'}`}
            />
          ))}
        </div>
        <div className="flex gap-2">
          {step > 0 && (
            <Button variant="ghost" onClick={() => setStep(step - 1)}>
              {t('Back')}
            </Button>
          )}
          <Button variant="primary" onClick={() => (last ? onDone() : setStep(step + 1))}>
            {last ? t('Get started') : t('Next')}
          </Button>
        </div>
      </div>
    </section>
  );
}
