import type { Settings } from '../core/storage';

/** Apply a change to the stored settings (persisted immediately, synced to the popup). */
export type SaveFn = (mutate: (draft: Settings) => void) => void;
