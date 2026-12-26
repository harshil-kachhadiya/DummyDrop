import type { FillMode } from '../types';
import type { Rng } from './rng';

export * from './alias';
export * from './checksums';
export * from './dates';
export * from './extras';
export * from './identity';
export * from './locales';
export * from './pattern';
export * from './produce';
export * from './qa';
export * from './regions';
export * from './rng';
export * from './validate';

/**
 * Order in which saved custom values are tried for a field, per mode.
 * - dummy: none (generated data)
 * - mine: in saved order
 * - randomMine: shuffled, so repeated fills vary
 * Returns undefined when dummy data should be used (including "mine" with no values saved).
 */
export function customValuesForMode(mode: FillMode, saved: readonly string[], rng: Rng): string[] | undefined {
  if (mode === 'dummy' || saved.length === 0) return undefined;
  return mode === 'mine' ? [...saved] : rng.shuffle(saved);
}
