import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AnimatedLogo } from '../../src/ui/AnimatedLogo';

describe('AnimatedLogo', () => {
  it('is decorative and carries its mode as a class', () => {
    const { container } = render(
      <>
        <AnimatedLogo mode="once" />
        <AnimatedLogo mode="loop" />
        <AnimatedLogo mode="static" />
      </>,
    );
    const logos = Array.from(container.querySelectorAll('svg'));
    expect(logos.map((s) => s.getAttribute('class'))).toEqual(['dd-logo once', 'dd-logo loop', 'dd-logo static']);
    for (const s of logos) {
      expect(s).toHaveAttribute('aria-hidden', 'true');
      expect(s).toHaveAttribute('focusable', 'false');
    }
  });

  it('gives every instance its own gradient and clip ids so several can share a page', () => {
    const { container } = render(
      <>
        <AnimatedLogo />
        <AnimatedLogo />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('[id]')).map((e) => e.id);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
    // Every url(#...) reference resolves to an id in the document.
    for (const el of container.querySelectorAll('[fill^="url(#"], [clip-path^="url(#"]')) {
      const ref = /url\(#([^)]+)\)/.exec(el.getAttribute('fill') ?? el.getAttribute('clip-path') ?? '')?.[1];
      expect(container.querySelector(`#${CSS.escape(ref as string)}`)).not.toBeNull();
    }
  });

  it('restarts the animation on hover when asked (by remounting the svg), and never in static mode', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <>
        <AnimatedLogo replayOnHover />
        <AnimatedLogo mode="static" replayOnHover />
      </>,
    );
    const [animated, still] = Array.from(container.querySelectorAll('svg')) as SVGSVGElement[];
    await user.hover(animated as SVGSVGElement);
    expect(container.querySelectorAll('svg')[0]).not.toBe(animated); // replaced => animation restarted
    await user.hover(still as SVGSVGElement);
    expect(container.querySelectorAll('svg')[1]).toBe(still);
  });

  it('sizes the svg', () => {
    const { container } = render(<AnimatedLogo size={92} />);
    const svg = container.querySelector('svg') as SVGSVGElement;
    expect([svg.getAttribute('width'), svg.getAttribute('height'), svg.getAttribute('viewBox')]).toEqual([
      '92',
      '92',
      '0 0 128 128',
    ]);
  });
});
