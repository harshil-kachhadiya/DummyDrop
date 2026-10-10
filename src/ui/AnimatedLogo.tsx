import { useId, useState } from 'react';

type Mode = 'once' | 'loop' | 'static';

/**
 * The DummyDrop mark with a short story: a drop falls into a form field, squashes on impact,
 * sends out a ripple, and the field fills. Decorative (hidden from assistive tech).
 *
 * - `once`: plays a single time when it appears (popup header, settings header)
 * - `loop`: repeats with a pause (welcome screen)
 * - `static`: no motion
 *
 * Motion is CSS only (see `.dd-logo` in app.css) and is switched off by `prefers-reduced-motion`,
 * in which case the logo rests in its final pose. `replayOnHover` restarts the animation.
 */
export function AnimatedLogo({
  size = 28,
  mode = 'once',
  replayOnHover = false,
}: {
  size?: number;
  mode?: Mode;
  replayOnHover?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const [plays, setPlays] = useState(0);
  return (
    <svg
      // Changing the key remounts the SVG, which restarts every CSS animation inside it.
      key={plays}
      className={`dd-logo ${mode}`}
      width={size}
      height={size}
      viewBox="0 0 128 128"
      aria-hidden="true"
      focusable="false"
      onMouseEnter={replayOnHover && mode !== 'static' ? () => setPlays((n) => n + 1) : undefined}
    >
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7676EB" />
          <stop offset="1" stopColor="#4A4AC4" />
        </linearGradient>
        <linearGradient id={`${uid}-drop`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#E4E4FF" />
        </linearGradient>
        <clipPath id={`${uid}-clip`}>
          <rect width="128" height="128" rx="28" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${uid}-clip)`}>
        <rect width="128" height="128" fill={`url(#${uid}-bg)`} />
        <rect x="26" y="88" width="76" height="14" rx="7" fill="#FFFFFF" fillOpacity="0.28" />
        <rect className="fill" x="32" y="92.5" width="48" height="5" rx="2.5" fill="#FFFFFF" fillOpacity="0.9" />
        <circle className="ripple" cx="64" cy="91" r="14" fill="none" stroke="#FFFFFF" strokeWidth="2.5" />
        <g className="drop">
          <path d="M64 20c15.5 18 26 31 26 45a26 26 0 0 1-52 0c0-14 10.500-27 26-45Z" fill={`url(#${uid}-drop)`} />
          <path
            d="M52 66a12 12 0 0 0 8 11.500"
            fill="none"
            stroke="#6C6CE0"
            strokeWidth="4"
            strokeLinecap="round"
            strokeOpacity="0.55"
          />
        </g>
      </g>
    </svg>
  );
}
