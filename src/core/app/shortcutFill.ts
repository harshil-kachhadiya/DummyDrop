import type { TabSession } from '../messaging/tab';
import type { Learned } from '../storage/learned';
import { recordedForSite, type Settings } from '../storage/schema';
import {
  activeProfile,
  executeFill,
  fillAllKeys,
  nextFieldKey,
  resolveChoices,
  withoutCardFields,
  type SiteChoices,
} from './orchestrate';

/** `all` = every detected field, `field` = only the one the cursor is in, `next` = the next empty one. */
export type ShortcutMode = 'all' | 'field' | 'next';

export interface ShortcutContext {
  /** The site of the page ('' for a local file). */
  host: string;
  settings: Settings;
  /** Types the user chose earlier on this site. */
  remembered: SiteChoices | undefined;
  /** Field wording the user has taught FillWink on other sites. */
  learned?: Learned;
}

/**
 * Fill from a keyboard shortcut, without the popup, using the active profile if there is one. Returns how many
 * fields were filled, or null when there was nothing to fill. Card fields are left alone until the one-time card
 * warning has been accepted in the popup.
 */
export async function fillFromKeyboard(
  session: TabSession,
  mode: ShortcutMode,
  { host, settings, remembered, learned }: ShortcutContext,
): Promise<number | null> {
  const focused = mode === 'field' ? await session.focusedField() : null;
  const fields = session.fields;
  const choices = resolveChoices(fields, remembered, settings.customFields, learned);
  const profile = activeProfile(settings);
  const recorded = recordedForSite(profile?.recorded, host);
  const guess = settings.unknownFieldFill !== 'skip';

  let keys: Set<string>;
  if (mode === 'all') {
    keys = fillAllKeys(fields, choices, guess, recorded);
  } else {
    const key =
      mode === 'next'
        ? nextFieldKey(fields, choices, guess, recorded)
        : focused && focused.field.field.skipGuess !== 'captcha'
          ? focused.field.key
          : null;
    keys = new Set(key ? [key] : []);
  }
  if (!settings.cardWarningAck) keys = withoutCardFields(fields, keys, choices);
  if (keys.size === 0) return null;

  const { summary } = await executeFill(session, {
    keys,
    // Putting the cursor in a field and asking for it to be filled is choosing it.
    explicit: mode === 'field',
    settings,
    choices,
    useProfile: profile !== null,
    recorded,
    // One seed per page, so fields filled one at a time still agree (name and email, password and confirmation).
    ...(focused ? { seed: focused.seed, keepFocus: true } : {}),
  });
  return summary.filled;
}
