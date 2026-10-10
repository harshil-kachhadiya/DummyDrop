import type { FieldType } from '../types';

/** Everything the page tells us about a control; the only input to detection. */
export interface Signals {
  /** `type` attribute, or 'textarea' / 'select' / 'contenteditable'. */
  inputType: string;
  name?: string;
  id?: string;
  placeholder?: string;
  ariaLabel?: string;
  /** Text of the associated <label> / aria-labelledby. */
  label?: string;
  autocomplete?: string;
  /** Text near the control: preceding cell, legend, heading, sibling. */
  nearby?: string;
  pattern?: string;
  maxLength?: number;
  /** For selects: the option texts, joined. */
  optionsText?: string;
}

export interface Candidate {
  type: FieldType;
  score: number;
}

export interface Detection {
  type: FieldType;
  /** 0..1; how sure we are that `type` is right. */
  confidence: number;
  /** True when the UI should offer a manual type dropdown. */
  needsReview: boolean;
  /** Runner-up types, best first (for the dropdown ordering). */
  alternatives: Candidate[];
}

/** Lowercase, split camelCase / snake / brackets / digits-glued words into plain words. */
export function normalize(text: string | undefined): string {
  if (!text) return '';
  return text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.[\]$:/\\()#*{}|]+/g, ' ')
    .replace(/'s\b/gi, 's')
    .replace(/['’"]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
