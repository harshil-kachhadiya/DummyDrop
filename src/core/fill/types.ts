import type { GeneratorOptions, Identity } from '../generators';
import type { FieldType } from '../types';

export interface FillItem {
  /** Frame-local field id from the scanner. */
  id: string;
  /** Final type to fill (after manual override / remembered choice); 'custom' = one of the user's own fields. */
  type: FieldType | 'custom';
  /** Ordered user-supplied values to try instead of dummy data. */
  custom?: string[];
  /** The user ticked this field themselves (required to fill risky fields). */
  explicit?: boolean;
}

export interface FillRequest {
  requestId: string;
  /** Per-fill seed: same seed + same page = same values. */
  seed: number;
  /** One identity shared by every frame so name/email/phone agree. */
  identity: Identity;
  opts: GeneratorOptions;
  items: FillItem[];
}

export interface FillResult {
  id: string;
  status: 'filled' | 'skipped';
  /** Why a field was skipped, in plain language. */
  reason?: string;
}
