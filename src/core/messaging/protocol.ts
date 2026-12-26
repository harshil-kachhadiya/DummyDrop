import type { FillRequest, FillResult } from '../fill/types';
import type { ScannedField } from '../scanner/types';

/** Port name used between the popup and each frame's scanner. */
export const PORT_NAME = 'dummydrop';

/** Popup -> frame. */
export type ToFrame =
  | { t: 'scan' }
  /** Outline a field (and scroll it into view); null clears. */
  | { t: 'highlight'; id: string | null }
  | { t: 'fill'; request: FillRequest }
  /** Restore the previous values of this frame's last fill. */
  | { t: 'undo'; requestId: string }
  /** Which field is the cursor in? */
  | { t: 'focused'; requestId: string }
  /** Read the current value of every field (recording mode), keyed by fingerprint. */
  | { t: 'captureValues'; requestId: string };

/** Frame -> popup. */
export type FromFrame =
  /** Sent in reply to `scan` and again whenever the page's fields change. */
  | {
      t: 'fields';
      fields: ScannedField[];
      undoCount: number;
      /** Origins of visible iframes from other sites that this frame cannot look into. */
      blockedFrames: string[];
    }
  /** The user is hovering a field on the page (null = left it). */
  | { t: 'hover'; id: string | null }
  | { t: 'fill-result'; requestId: string; results: FillResult[] }
  | { t: 'undo-result'; requestId: string; restored: number }
  | { t: 'focused-result'; requestId: string; id: string | null; seed: number }
  | { t: 'captured'; requestId: string; values: Record<string, string>; skipped: number };
