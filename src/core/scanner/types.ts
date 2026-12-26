import type { Detection, Risk } from '../detection';
import type { ValuePart } from '../fieldKinds';
import type { DateFormat, TimeFormat } from '../generators/dates';
import type { Constraints } from '../types';

export type ControlKind = 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'contenteditable';

export interface FieldOption {
  value: string;
  label: string;
  /** Looks like a placeholder ("Select...", empty value) and must not be picked. */
  placeholder?: boolean;
}

/** Serializable description of one fillable control (or radio group). */
export interface ScannedField {
  /** Stable for the lifetime of the element, across re-scans. */
  id: string;
  kind: ControlKind;
  /** `type` attribute, or 'textarea' / 'select' / 'contenteditable'. */
  inputType: string;
  /** Best human label for the popup row. */
  label: string;
  name?: string;
  detection: Detection;
  constraints: Constraints;
  /** Select options or radio options. */
  options?: FieldOption[];
  risk: Risk;
  /** Key used to remember a manual type choice for this site (hostname + this). */
  fingerprint: string;
  /** How this text field says it wants dates written (e.g. DD/MM/YYYY), when the page says. */
  dateFormat?: DateFormat;
  /** How this text field says it wants a time written, when the page says. */
  timeFormat?: TimeFormat;
  /** This control holds one piece of the value: the day, month or year of a date, or a country's code. */
  part?: ValuePart;
  /** An expiry field that wants the year in four digits (MM/YYYY). */
  longYear?: boolean;
  /** A grade field's highest grade (10 for CGPA, 4 for GPA), when it is not a percentage. */
  gradeMax?: number;
  /** A search box or captcha: never filled by Fill all or by guessing (only if you tick it yourself). */
  skipGuess?: 'search' | 'captcha';
  /** The control already contains a value / is checked. */
  hasValue: boolean;
}
