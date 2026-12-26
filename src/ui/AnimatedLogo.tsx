import { useId, useState } from 'react';

type Mode = 'once' | 'loop' | 'static';

/**
 * The FillWink mark: a form field is drawn, then ticked. Decorative (hidden from assistive tech).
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
        <linearGradient id={`${uid}-box`} gradientUnits="userSpaceOnUse" x1="10" y1="16" x2="112" y2="112">
          <stop offset="0" stopColor="#5B7CFF" />
          <stop offset="1" stopColor="#3D45E0" />
        </linearGradient>
        <linearGradient id={`${uid}-tick`} gradientUnits="userSpaceOnUse" x1="10" y1="16" x2="112" y2="112">
          <stop offset="0" stopColor="#25D9B8" />
          <stop offset="1" stopColor="#0FAE96" />
        </linearGradient>
      </defs>
      <path
        className="tick1"
        pathLength={1}
        d="M80 23H33a18 18 0 0 0-18 18v46a18 18 0 0 0 18 18h54a18 18 0 0 0 18-18V74"
        fill="none"
        stroke={`url(#${uid}-box)`}
        strokeWidth="16"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="tick2"
        pathLength={1}
        d="m43 60 20 20 51-56"
        fill="none"
        stroke={`url(#${uid}-tick)`}
        strokeWidth="17"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
