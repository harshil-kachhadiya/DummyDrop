import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  activeProfile,
  effectiveType,
  executeFill,
  fillAllKeys,
  isScannableUrl,
  codeValues,
  learnedFor,
  matchCustomField,
  otpTargets,
  pendingNotice,
  profileValuesFromRecording,
  recordChoice,
  reconcileSelection,
  requiredKeys,
  resolveChoices,
  sitePattern,
  targetsCardFields,
  unsure,
  WHATS_NEW_URL,
  withoutSensitive,
  wordingKey,
  type ModeOverride,
} from '../core/app';
import type { QaMode } from '../core/generators';
import type { TrackedField } from '../core/fill';
import { DEFAULT_PASSWORD_RULES } from '../core/generators';
import { mergeRecorded, normalizeHost, recordedForSite, siteKeyOf } from '../core/storage';
import { isCustomChoice, type FieldChoice } from '../core/types';
import {
  AlertIcon,
  BanIcon,
  DiceIcon,
  PinIcon,
  RecordIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  SpinnerIcon,
  UndoIcon,
} from '../ui/icons';
import { AnimatedLogo } from '../ui/AnimatedLogo';
import { Button, Dialog, IconButton } from '../ui/primitives';
import type { PopupEnv, Variant } from './env';
import { FieldRow, type RowOutcome } from './FieldRow';
import { FrameAccessNotice } from './FrameAccessNotice';
import { t, useLanguage } from '../i18n';
import { useLearned, useSettings, useSites, useTheme } from '../ui/hooks';
import { Notice } from './Notice';
import { Onboarding } from './Onboarding';
import { ScanSkeleton, StateView } from './StateView';
import { Toast, type ToastData } from './Toast';
import { useTabSession } from './useTabSession';

type FillKind = 'selected' | 'all' | 'profile';

const SOURCE_OPTIONS: { value: ModeOverride; label: string }[] = [
  { value: 'settings', label: 'Per settings' },
  { value: 'dummy', label: 'Dummy data' },
  { value: 'mine', label: 'My values' },
  { value: 'randomMine', label: 'Random from mine' },
];

/** QA test data: values meant to find bugs rather than to pass validation. */
const QA_OPTIONS: { value: QaMode; label: string }[] = [
  { value: 'invalid', label: 'Invalid values' },
  { value: 'max', label: 'Maximum length' },
  { value: 'over', label: 'One over the limit' },
  { value: 'special', label: 'Special characters' },
  { value: 'unicode', label: 'Emoji & Unicode' },
  { value: 'spaces', label: 'Spaces around text' },
];
const QA_VALUES = new Set<string>(QA_OPTIONS.map((o) => `qa:${o.value}`));

const HOVER_DELAY_MS = 50;

export function PopupApp({ env, variant = 'popup' }: { env: PopupEnv; variant?: Variant }) {
  const { settings, update } = useSettings(env.settings);
  const profile = settings ? activeProfile(settings) : null;
  const sites = useSites(env.sites);
  const learned = useLearned(env.learned);
  useTheme(settings?.theme);
  useLanguage(settings?.language);

  const {
    status,
    tabId,
    host,
    fields,
    undoCount,
    hoverKey,
    needAccess,
    requestFrameAccess,
    getSession,
    retry,
    rescan,
  } = useTabSession(env, settings?.siteRules ?? null);
  const siteKey = host === null || host === undefined ? null : siteKeyOf(host);
  const remembered = siteKey ? sites[siteKey] : undefined;
  const customFields = useMemo(() => settings?.customFields ?? [], [settings?.customFields]);
  /** What the active profile recorded on this site. */
  const recorded = useMemo(() => recordedForSite(profile?.recorded, siteKey), [profile?.recorded, siteKey]);
  // What each field will be filled as: your remembered choice, else your own field matched by keyword, else detection.
  const choices = useMemo(
    () => resolveChoices(fields, remembered, customFields, learned),
    [fields, remembered, customFields, learned],
  );
  /** A field settled by wording you taught FillWink on other sites (not by this site's own memory). */
  const isLearned = useCallback(
    (tf: TrackedField): boolean =>
      !remembered?.[tf.field.fingerprint] &&
      matchCustomField(tf, customFields) === null &&
      learnedFor(tf, learned) !== null,
    [remembered, customFields, learned],
  );

  // `seen` remembers which fields were already offered for default-ticking, so a field the
  // user unticks is not re-ticked on the next scan. Kept in state (not a ref) so updates stay pure.
  const [selection, setSelection] = useState<{ selected: ReadonlySet<string>; seen: ReadonlySet<string> }>({
    selected: new Set(),
    seen: new Set(),
  });
  const selected = selection.selected;
  const setSelected = useCallback((change: (prev: ReadonlySet<string>) => ReadonlySet<string>) => {
    setSelection((s) => ({ ...s, selected: change(s.selected) }));
  }, []);
  const [outcomes, setOutcomes] = useState<Record<string, RowOutcome>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [announcement, setAnnouncement] = useState({ text: '', n: 0 });
  const [source, setSource] = useState<string>('settings');
  const qa: QaMode | null = QA_VALUES.has(source) ? (source.slice(3) as QaMode) : null;
  const override: ModeOverride = qa ? 'settings' : (source as ModeOverride);
  const [pendingCard, setPendingCard] = useState<FillKind | null>(null);
  const [lastKind, setLastKind] = useState<FillKind | null>(null);
  const [code, setCode] = useState('');
  const otp = useMemo(() => otpTargets(fields, choices), [fields, choices]);
  const [accessDenied, setAccessDenied] = useState(false);
  const toastId = useRef(0);

  // Keep the selection in step with the page whenever the field list changes. Adjusting state
  // during render (rather than in an effect) avoids a wasted render with stale selection.
  const [prevTabId, setPrevTabId] = useState(tabId);
  const [prevFields, setPrevFields] = useState(fields);
  const scanning = status.kind === 'ready' && status.scanning;
  if (tabId !== prevTabId) {
    // The side panel follows the user to another tab: that tab's selection starts fresh.
    setPrevTabId(tabId);
    setSelection({ selected: new Set(), seen: new Set() });
    setOutcomes({});
  } else if (fields !== prevFields && !scanning) {
    // (While a scan is in flight the list is momentarily empty; that must not wipe the selection.)
    setPrevFields(fields);
    setSelection(reconcileSelection(selection, fields, choices));
  }

  const say = useCallback((text: string) => {
    // A fresh `n` remounts the live region's text so identical messages are re-announced.
    setAnnouncement((prev) => ({ text, n: prev.n + 1 }));
  }, []);

  const showToast = useCallback(
    (data: Omit<ToastData, 'id'>) => {
      setToast({ ...data, id: ++toastId.current });
      say([data.headline, data.detail].filter(Boolean).join('. '));
    },
    [say],
  );

  const dismissToast = useCallback(() => setToast(null), []);

  // ---- hover highlight (popup -> page) ----
  const fadeOnHover = settings?.floatingFade ?? false;
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onHover = useCallback(
    (key: string | null) => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      hoverTimer.current = setTimeout(() => getSession()?.highlight(key), key === null ? 0 : HOVER_DELAY_MS);
      // Floating window: fade while pointing at a field so the page behind it shows through.
      if (variant === 'floating' && fadeOnHover) env.floating.command('peek', key !== null);
    },
    [getSession, variant, fadeOnHover, env],
  );
  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    },
    [],
  );

  const toggle = useCallback(
    (key: string) => {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [setSelected],
  );

  const selectable = useMemo(() => fields.filter((f) => !f.field.risk), [fields]);
  const allSelected = selectable.length > 0 && selectable.every((f) => selected.has(f.key));
  const toggleAll = useCallback(() => {
    setSelected(() => (allSelected ? new Set() : new Set(selectable.map((f) => f.key))));
  }, [allSelected, selectable, setSelected]);

  const onTypeChange = useCallback(
    (tf: TrackedField, type: FieldChoice) => {
      if (!siteKey) return;
      // Back to plain detection is stored as "no choice", unless one of your fields would otherwise claim the field.
      const backToDetected = type === tf.field.detection.type && matchCustomField(tf, customFields) === null;
      void env.sites.setChoice(siteKey, tf.field.fingerprint, backToDetected ? null : type);
      // Teach the wording, so other sites with the same words are recognised without asking. Only choices made
      // for fields FillWink was unsure about are taught; taking a choice back forgets it.
      const wording = wordingKey(tf.field.label);
      if (wording) {
        const teach = unsure(tf) && !backToDetected && type !== 'unknown' && !isCustomChoice(type) ? type : null;
        void env.learned.update((l) => recordChoice(l, siteKey, wording, teach));
      }
      setOutcomes((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== tf.key)));
      setSelected((prev) => {
        const next = new Set(prev);
        if (type === 'unknown') next.delete(tf.key);
        else next.add(tf.key);
        return next;
      });
    },
    [env.sites, env.learned, siteKey, setSelected, customFields],
  );

  // ---- actions ----
  const keysFor = useCallback(
    (kind: FillKind): Set<string> =>
      kind === 'selected'
        ? new Set(selected)
        : fillAllKeys(fields, choices, settings?.unknownFieldFill !== 'skip', override === 'dummy' ? {} : recorded),
    [selected, fields, choices, settings?.unknownFieldFill, recorded, override],
  );

  const run = useCallback(
    async (kind: FillKind) => {
      const s = getSession();
      if (!s || !settings) return;
      const keys = keysFor(kind);
      if (keys.size === 0) {
        showToast({ tone: 'none', headline: t('Nothing to fill'), detail: t('Tick at least one field first.') });
        return;
      }
      setBusy(true);
      setLastKind(kind);
      try {
        const res = await executeFill(s, {
          keys,
          explicit: kind === 'selected',
          settings,
          choices,
          override,
          ...(qa ? { qa } : {}),
          useProfile: kind === 'profile',
          recorded,
        });
        const map: Record<string, RowOutcome> = {};
        for (const o of res.outcomes) map[o.key] = { status: o.status, ...(o.reason ? { reason: o.reason } : {}) };
        setOutcomes(map);
        const { summary } = res;
        if (summary.filled > 0) void update((s) => void (s.fillCount += 1));
        showToast({
          tone: summary.tone,
          headline: summary.filled === 0 ? t('Nothing was filled') : t(summary.headline),
          ...(summary.detail ? { detail: t(summary.detail) } : {}),
          undo: summary.filled > 0,
        });
      } catch {
        showToast({
          tone: 'none',
          headline: t("Couldn't fill this page"),
          detail: t('Reload the page and try again.'),
        });
      } finally {
        setBusy(false);
      }
    },
    [getSession, settings, keysFor, choices, override, qa, recorded, showToast, update],
  );

  /** QA: tick only the fields the page marks as required. */
  const tickRequired = useCallback(() => {
    const keys = requiredKeys(fields);
    if (keys.size === 0) {
      showToast({
        tone: 'none',
        headline: t('No required fields found'),
        detail: t('This page does not mark any field as required.'),
      });
      return;
    }
    setSelected(() => keys);
    showToast({
      tone: 'info',
      headline: keys.size === 1 ? t('Ticked 1 required field') : t('Ticked {n} required fields', { n: keys.size }),
      detail: t('Now press Fill selected to fill just these.'),
    });
  }, [fields, setSelected, showToast]);

  /** QA: empty the ticked fields, so the same test can be run again without reloading the page. */
  const clearTicked = useCallback(async () => {
    const s = getSession();
    if (!s || !settings) return;
    if (selected.size === 0) {
      showToast({ tone: 'none', headline: t('Nothing to clear'), detail: t('Tick at least one field first.') });
      return;
    }
    setBusy(true);
    try {
      const res = await executeFill(s, { keys: new Set(selected), explicit: true, settings, choices, qa: 'clear' });
      setOutcomes({});
      const { summary } = res;
      showToast({
        tone: summary.tone,
        headline:
          summary.filled === 0
            ? t('Nothing was cleared')
            : t('Cleared {n} of {total}', { n: summary.filled, total: summary.total }),
        ...(summary.detail ? { detail: t(summary.detail) } : {}),
        undo: summary.filled > 0,
      });
    } catch {
      showToast({ tone: 'none', headline: t("Couldn't clear this page"), detail: t('Reload the page and try again.') });
    } finally {
      setBusy(false);
    }
  }, [getSession, settings, selected, choices, showToast]);

  /** Type the code you received once, and it goes into the code field, or one character per box. */
  const fillCode = useCallback(async () => {
    const s = getSession();
    if (!s || !settings || !otp) return;
    const parsed = codeValues(code, otp);
    if (!parsed.ok) {
      showToast({ tone: 'none', headline: t("Couldn't use that code"), detail: t(parsed.message) });
      return;
    }
    setBusy(true);
    try {
      const res = await executeFill(s, {
        keys: new Set(otp.keys),
        explicit: true,
        settings,
        choices,
        overrides: parsed.values,
      });
      const map: Record<string, RowOutcome> = {};
      for (const o of res.outcomes) map[o.key] = { status: o.status, ...(o.reason ? { reason: o.reason } : {}) };
      setOutcomes(map);
      const { summary } = res;
      if (summary.filled > 0) void update((s) => void (s.fillCount += 1));
      showToast({
        tone: summary.tone,
        headline: summary.filled === 0 ? t('The code was not entered') : t('Verification code entered'),
        ...(summary.detail ? { detail: t(summary.detail) } : {}),
        undo: summary.filled > 0,
      });
      if (summary.filled > 0) setCode('');
    } catch {
      showToast({ tone: 'none', headline: t("Couldn't enter the code"), detail: t('Reload the page and try again.') });
    } finally {
      setBusy(false);
    }
  }, [getSession, settings, otp, code, choices, showToast, update]);

  const requestFill = useCallback(
    (kind: FillKind) => {
      if (!settings) return;
      // One-time reminder before card fields are touched.
      // (QA test values are not real card numbers, so the test-card reminder does not apply to them.)
      if (!qa && !settings.cardWarningAck && targetsCardFields(fields, keysFor(kind), choices)) {
        setPendingCard(kind);
        return;
      }
      void run(kind);
    },
    [settings, fields, keysFor, choices, run, qa],
  );

  // ---- recording: capture what the user types into the page, into the active profile ----
  // The profile and tab are fixed at the start: that is what the button said it would record.
  const [recording, setRecording] = useState<{ profileId: string; tabId: number | null } | null>(null);
  useEffect(() => {
    if (!recording || recording.tabId === (tabId ?? null)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the side panel moved to another tab
    setRecording(null);
    showToast({
      tone: 'none',
      headline: t('Recording stopped'),
      detail: t('You moved to another tab, so nothing was saved. Record one page at a time.'),
    });
  }, [recording, tabId, showToast]);

  const stopRecording = useCallback(
    async (profileId: string) => {
      const p = settings?.profiles.find((x) => x.id === profileId);
      const failed = (detail: string): void =>
        showToast({ tone: 'none', headline: t('Nothing was recorded'), detail: t(detail) });
      if (!p || siteKey === null) return failed('The profile you were recording into is gone.');
      const captured = await getSession()
        ?.captureValues()
        .catch(() => null);
      if (!captured) return failed("FillWink couldn't read the page. Reload it and record again.");
      const { values, skipped } = withoutSensitive(captured, fields, choices);
      const n = Object.keys(values).length;
      const note =
        skipped > 0
          ? ` ${skipped === 1 ? t('1 sensitive field was not saved.') : t('{n} sensitive fields were not saved.', { n: skipped })}`
          : '';
      if (n === 0) {
        showToast({
          tone: 'none',
          headline: t('Nothing was recorded'),
          detail: `${t('No ordinary fields had a value on the page.')}${note}`,
        });
        return;
      }
      // The same values also go into the profile's own boxes (First name, Email...) wherever the field was recognised.
      const boxes = profileValuesFromRecording(fields, choices, values, {
        locale: settings?.locale ?? 'IN',
        password: settings?.password ?? DEFAULT_PASSWORD_RULES,
        now: Date.now(),
      });
      const boxCount = Object.keys(boxes).length;
      const stored = await update((draft) => {
        const dp = draft.profiles.find((x) => x.id === p.id);
        if (!dp) return;
        dp.recorded = mergeRecorded(dp.recorded, siteKey, values);
        dp.values = { ...dp.values, ...boxes };
      });
      // Say what was really kept, not what was asked for.
      const kept = recordedForSite(stored?.profiles.find((x) => x.id === p.id)?.recorded, siteKey);
      const saved = Object.entries(values).filter(([fp, v]) => kept[fp] === v).length;
      if (saved === 0) {
        showToast({ tone: 'none', headline: t("Couldn't save what you typed"), detail: t('Try recording again.') });
        return;
      }
      const left = n - saved;
      const tooMuch =
        left > 0
          ? ` ${left === 1 ? t('1 value was too long or too many to keep.') : t('{n} values were too long or too many to keep.', { n: left })}`
          : '';
      showToast({
        tone: left > 0 ? 'partial' : 'success',
        headline: saved === 1 ? t('Saved 1 value') : t('Saved {n} values', { n: saved }),
        detail: `${boxCount > 0 ? t('Added to “{name}”, and {count} to its fields.', { name: p.name, count: boxCount }) : t('Added to “{name}”.', { name: p.name })}${note}${tooMuch}`,
      });
    },
    [settings, siteKey, getSession, fields, choices, update, showToast],
  );

  const toggleRecording = useCallback(() => {
    if (recording) {
      setRecording(null);
      void stopRecording(recording.profileId);
      return;
    }
    if (!profile) {
      showToast({
        tone: 'none',
        headline: t('Choose a profile first'),
        detail: t('Recording saves into the active profile.'),
      });
      return;
    }
    setRecording({ profileId: profile.id, tabId: tabId ?? null });
    showToast({
      tone: 'info',
      headline: t('Recording started'),
      detail:
        variant === 'popup'
          ? t('The popup closes when you click the page. Keep FillWink open (pin it) to record.')
          : t('Fill in the page yourself, then press Stop recording. Passwords and card details are never saved.'),
    });
  }, [recording, stopRecording, profile, tabId, showToast, variant]);

  const undo = useCallback(async () => {
    const s = getSession();
    if (!s) return;
    const n = await s.undo();
    setOutcomes({});
    showToast({
      tone: 'info',
      headline: n > 0 ? (n === 1 ? t('Restored 1 field') : t('Restored {n} fields', { n })) : t('Nothing to undo'),
    });
  }, [getSession, showToast]);

  // "Keep active on this site": optional per-host access, so the panel keeps working across tabs and
  // cross-site navigation without clicking the icon each time.
  const pattern = host && isScannableUrl(`https://${host}`) ? sitePattern(host) : null;
  const [siteState, setSiteState] = useState<{ pattern: string; on: boolean } | null>(null);
  useEffect(() => {
    if (!pattern) return;
    let alive = true;
    const refresh = (): void => {
      env.siteAccess
        .has(pattern)
        .then((on) => alive && setSiteState({ pattern, on }))
        .catch(() => undefined);
    };
    refresh();
    const off = env.onSiteAccessChange?.(refresh);
    return () => {
      alive = false;
      off?.();
    };
  }, [env, pattern]);
  const siteOn = pattern !== null && siteState?.pattern === pattern && siteState.on;

  const toggleSite = (): void => {
    if (!pattern || !host) return;
    // Both calls start inside the click: the browser only shows the permission prompt for a user gesture.
    if (siteOn) {
      void env.siteAccess.remove([pattern]).then((removed) => {
        if (!removed) return;
        setSiteState({ pattern, on: false });
        showToast({
          tone: 'info',
          headline: t('No longer always active on {host}', { host }),
          detail: t('Click the icon on a page there to use it again.'),
        });
      });
      return;
    }
    void env.siteAccess
      .request([pattern])
      .then((granted) => {
        setSiteState({ pattern, on: granted });
        showToast(
          granted
            ? {
                tone: 'info',
                headline: t('Active on {host}', { host }),
                detail: t('No need to click the icon again on this site.'),
              }
            : {
                tone: 'none',
                headline: t('Access was not granted'),
                detail: t('FillWink still works when you click its icon on a page.'),
              },
        );
      })
      .catch(() =>
        showToast({
          tone: 'none',
          headline: t("Couldn't add this site"),
          detail: t('FillWink still works when you click its icon on a page.'),
        }),
      );
  };

  // Pin / unpin: keep FillWink open in the docked side panel instead of the popup.
  const togglePin = (): void => {
    if (!settings) return;
    const floating = settings.openStyle === 'floating';
    const where = floating ? t('the floating window') : t('the side panel');
    if (!settings.keepOpen && variant === 'popup') {
      // Opening must start inside this click (browser requirement). The popup may only go away once
      // the choice is also saved: closing a page cancels writes that are still in flight.
      const opened = floating ? env.floating.open() : env.panel.open();
      const saved = update((s) => void (s.keepOpen = true));
      Promise.all([opened, saved])
        .then(() => env.closeSelf())
        .catch(() =>
          showToast({
            tone: 'none',
            headline: t("Couldn't open {where}", { where }),
            detail: t('Your browser may not support it. FillWink will keep using the popup.'),
          }),
        );
      return;
    }
    const saved = update((s) => void (s.keepOpen = !s.keepOpen));
    if (!settings.keepOpen) return;
    // Unpinning from inside the persistent UI: take it away, but only after the change is stored,
    // because closing the window destroys this page (and any write still pending).
    if (variant === 'floating') {
      void saved.then(() => env.floating.command('close'));
    } else if (variant === 'panel') {
      void saved
        .then(() => env.panel.close())
        .then((closed) => {
          if (!closed) {
            showToast({
              tone: 'info',
              headline: t('The icon opens the popup again'),
              detail: t('Close this panel with the ✕ at the top of the side panel.'),
            });
          }
        });
    }
  };

  // Start the permission request straight from the click: browsers require a user gesture.
  const allowFrames = (): void => {
    void requestFrameAccess().then((granted) => setAccessDenied(!granted));
  };

  // ---- render ----
  if (!settings) {
    return <div className="h-full" aria-busy="true" />;
  }
  if (!settings.onboarded) {
    return (
      <Onboarding
        onDone={() =>
          void update((s) => {
            s.onboarded = true;
            // A new install has nothing to catch up on.
            s.lastSeenVersion = env.version;
          })
        }
      />
    );
  }

  const notice = pendingNotice(settings, env.version, env.reviewUrl);
  const ready = status.kind === 'ready';
  const hasFields = ready && fields.length > 0;
  // Actions only make sense while loading/scanning or once fields exist (no dead buttons on error/empty/blocked screens).
  const showFooter = status.kind === 'loading' || (status.kind === 'ready' && (status.scanning || fields.length > 0));

  let body: React.ReactNode;
  if (status.kind === 'loading' || (status.kind === 'ready' && status.scanning && fields.length === 0)) {
    body = <ScanSkeleton />;
  } else if (status.kind === 'needs-grant') {
    body = (
      <StateView
        icon={<PinIcon size={22} />}
        title={t('Click the FillWink icon on this page')}
        message={t(
          "The browser gives FillWink access to a page only when you click its toolbar icon (or press Alt+Shift+F) on that page. On sites you use often, turn on the shield button once to skip this. Chrome's own pages and the web store can't be scanned.",
        )}
      >
        <Button onClick={() => env.openOptions('access')}>{t('Always-on sites')}</Button>
      </StateView>
    );
  } else if (status.kind === 'restricted') {
    body = (
      <StateView
        tone={status.page.kind === 'restricted' || status.page.kind === 'none' ? 'neutral' : 'warn'}
        icon={<AlertIcon size={22} />}
        title={t(status.page.title)}
        message={t(status.page.message)}
      />
    );
  } else if (status.kind === 'blocked') {
    body = (
      <StateView
        icon={<BanIcon size={22} />}
        title={t('FillWink is off for {host}', { host: status.host })}
        message={t('This site is excluded in your site rules. You can turn it back on any time in settings.')}
      >
        <Button
          variant="primary"
          onClick={() =>
            void update((s) => {
              const h = normalizeHost(status.host);
              // Remove every rule that covers this host (e.g. "example.com" also blocks its subdomains).
              s.siteRules.blocklist = s.siteRules.blocklist.filter((d) => h !== d && !h.endsWith(`.${d}`));
              if (s.siteRules.mode === 'allowlist' && !s.siteRules.allowlist.includes(h)) s.siteRules.allowlist.push(h);
            })
          }
        >
          {t('Allow on this site')}
        </Button>
        <Button onClick={() => env.openOptions()}>{t('Site rules')}</Button>
      </StateView>
    );
  } else if (status.kind === 'error') {
    body = (
      <StateView
        tone="danger"
        icon={<AlertIcon size={22} />}
        title={t("Couldn't scan this page")}
        message={t(status.message)}
      >
        <Button variant="primary" onClick={retry}>
          {t('Try again')}
        </Button>
      </StateView>
    );
  } else if (fields.length === 0) {
    body = (
      <StateView
        icon={<SearchIcon size={22} />}
        title={t('No form fields found')}
        message={t(
          'FillWink also looks inside iframes and shadow DOM, and picks up forms that appear after the page loads.',
        )}
      >
        <Button variant="primary" onClick={rescan}>
          <RefreshIcon size={14} />
          {t('Scan again')}
        </Button>
        {needAccess.length > 0 && (
          <div className="w-full text-left">
            <FrameAccessNotice compact origins={needAccess} denied={accessDenied} onAllow={allowFrames} />
          </div>
        )}
      </StateView>
    );
  } else {
    body = (
      <>
        {needAccess.length > 0 && (
          <FrameAccessNotice origins={needAccess} denied={accessDenied} onAllow={allowFrames} />
        )}
        <ul role="list" aria-label={t('Detected fields')} className="m-0 list-none p-0">
          {fields.map((tf) => (
            <FieldRow
              key={tf.key}
              tf={tf}
              checked={selected.has(tf.key)}
              type={effectiveType(tf, choices)}
              remembered={Boolean(remembered?.[tf.field.fingerprint])}
              learned={isLearned(tf)}
              customFields={customFields}
              outcome={outcomes[tf.key]}
              hovered={hoverKey === tf.key}
              onToggle={toggle}
              onTypeChange={onTypeChange}
              onHover={onHover}
            />
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className="relative flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2">
          <AnimatedLogo size={24} mode="once" />
          <span className="text-sm font-semibold tracking-tight">FillWink</span>
          {host && <span className="max-w-[160px] truncate text-xs text-muted">{host}</span>}
        </div>
        <div className="flex items-center">
          {pattern && status.kind === 'ready' && (
            <IconButton
              label={
                siteOn
                  ? t('Stop keeping FillWink active on {host}', { host: host ?? '' })
                  : t('Keep FillWink active on {host}', { host: host ?? '' })
              }
              aria-pressed={siteOn}
              onClick={toggleSite}
              className={siteOn ? 'bg-accent-soft text-accent-text' : ''}
            >
              <ShieldIcon size={15} />
            </IconButton>
          )}
          {(settings.openStyle === 'floating' ? env.floating.supported : env.panel.supported) && (
            <IconButton
              label={
                settings.openStyle === 'floating'
                  ? settings.keepOpen
                    ? t('Unpin from floating window')
                    : t('Keep open in floating window')
                  : settings.keepOpen
                    ? t('Unpin from side panel')
                    : t('Keep open in side panel')
              }
              aria-pressed={settings.keepOpen}
              onClick={togglePin}
              className={settings.keepOpen ? 'bg-accent-soft text-accent-text' : ''}
            >
              <PinIcon size={15} />
            </IconButton>
          )}
          <IconButton label={t('Open settings')} onClick={() => env.openOptions()}>
            <SettingsIcon size={16} />
          </IconButton>
        </div>
      </header>

      {hasFields && (
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="-ml-2" onClick={toggleAll}>
              {allSelected ? t('Select none') : t('Select all')}
            </Button>
            <span className="text-xs text-muted" data-testid="count">
              {t('{n} of {total} selected', { n: selected.size, total: fields.length })}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <select
              aria-label={t('Data source for this fill')}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="h-7 max-w-[150px] rounded-md border border-line bg-bg px-1.5 text-xs"
            >
              {SOURCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {t(o.label)}
                </option>
              ))}
              <optgroup label={t('QA tests')}>
                {QA_OPTIONS.map((o) => (
                  <option key={o.value} value={`qa:${o.value}`}>
                    {t(o.label)}
                  </option>
                ))}
              </optgroup>
            </select>
            <IconButton label={t('Scan again')} className="h-7 w-7" onClick={rescan}>
              <RefreshIcon size={14} />
            </IconButton>
          </div>
        </div>
      )}

      {hasFields && (
        <div
          className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-4"
          role="group"
          aria-label={t('QA tools')}
        >
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            disabled={!ready || busy}
            onClick={tickRequired}
            title={t('Tick only the fields the page marks as required')}
          >
            {t('Required only')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!ready || busy || selected.size === 0}
            onClick={() => void clearTicked()}
            title={t('Empty the ticked fields. Undo brings the values back')}
          >
            {t('Clear ticked')}
          </Button>
          {qa && (
            <span className="ml-auto truncate text-[11px] font-medium text-accent-text" data-testid="qa-active">
              {t('QA test data')}
            </span>
          )}
        </div>
      )}

      {notice && (
        <Notice
          kind={notice}
          version={env.version}
          onPrimary={() => {
            if (notice === 'whatsNew') {
              env.openUrl(WHATS_NEW_URL);
              void update((s) => void (s.lastSeenVersion = env.version));
            } else {
              env.openUrl(env.reviewUrl);
              void update((s) => void (s.reviewState = 'done'));
            }
          }}
          onDismiss={() =>
            void update((s) => {
              if (notice === 'whatsNew') s.lastSeenVersion = env.version;
              else s.reviewState = 'done';
            })
          }
        />
      )}

      <main className="scroll-area min-h-0 flex-1" aria-busy={status.kind === 'ready' && status.scanning}>
        {body}
      </main>

      {toast && <Toast toast={toast} onUndo={() => void undo()} onDismiss={dismissToast} />}

      {showFooter && (
        <footer className="shrink-0 space-y-2 border-t border-line bg-surface px-4 py-3">
          {otp && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void fillCode();
              }}
            >
              <input
                type="text"
                aria-label={t('Verification code')}
                placeholder={otp.split ? t('{n}-character code', { n: otp.keys.length }) : t('Verification code')}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                spellCheck={false}
                className="h-8 min-w-0 flex-1 rounded-md border border-line bg-bg px-2.5 text-[13px]"
              />
              <Button type="submit" size="sm" disabled={!ready || busy || code.trim() === ''}>
                {t('Fill code')}
              </Button>
            </form>
          )}
          <div className="flex gap-2">
            <Button
              variant="primary"
              className="flex-1"
              disabled={!ready || busy || selected.size === 0}
              onClick={() => requestFill('selected')}
            >
              {busy ? <SpinnerIcon size={14} /> : null}
              {t('Fill selected')}
              {selected.size > 0 ? ` (${selected.size})` : ''}
            </Button>
            <Button disabled={!ready || busy || !hasFields} onClick={() => requestFill('all')}>
              {t('Fill all')}
            </Button>
          </div>
          <div className="flex h-8 items-center justify-between gap-2">
            <div className="flex items-center">
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2"
                disabled={undoCount === 0 || busy}
                onClick={() => void undo()}
              >
                <UndoIcon size={13} />
                {t('Undo last fill')}
              </Button>
              <IconButton
                label={t('Fill again with a new identity')}
                className="h-7 w-7"
                disabled={lastKind === null || busy || !ready}
                onClick={() => lastKind && requestFill(lastKind)}
              >
                <DiceIcon size={14} />
              </IconButton>
            </div>
            {settings.profiles.length > 0 ? (
              <div className="flex items-center gap-1">
                <select
                  aria-label={t('Active profile')}
                  value={settings.activeProfileId ?? ''}
                  disabled={recording !== null}
                  onChange={(e) => {
                    // Read the value now: a controlled select has reverted by the time the async update runs.
                    const id = e.target.value || null;
                    void update((s) => void (s.activeProfileId = id));
                  }}
                  className="h-7 max-w-[120px] rounded-md border border-line bg-bg px-1.5 text-xs"
                >
                  <option value="">{t('No profile')}</option>
                  {settings.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  disabled={!ready || busy || !hasFields || !profile}
                  onClick={() => requestFill('profile')}
                  title={
                    profile ? t('Fill everything with “{name}”', { name: profile.name }) : t('Choose a profile first')
                  }
                >
                  {t('Fill profile')}
                </Button>
                <Button
                  size="sm"
                  variant={recording ? 'danger' : 'secondary'}
                  disabled={!ready || (!recording && !profile)}
                  onClick={toggleRecording}
                  title={
                    recording
                      ? t('Stop recording and save what you typed into the profile')
                      : profile
                        ? t('Record what you fill in by hand into “{name}”', { name: profile.name })
                        : t('Choose a profile first')
                  }
                >
                  <RecordIcon size={12} />
                  {recording ? t('Stop recording') : t('Record')}
                </Button>
              </div>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => env.openOptions()}>
                {t('Create a profile')}
              </Button>
            )}
          </div>
        </footer>
      )}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        <span key={announcement.n}>{announcement.text}</span>
      </div>

      <Dialog open={pendingCard !== null} onClose={() => setPendingCard(null)} title={t('Test card numbers only')}>
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-muted">
          {t('FillWink fills card fields with well-known')} <strong className="text-ink">{t('test')}</strong>{' '}
          {t(
            "numbers such as 4111 1111 1111 1111. They are meant for sandbox and staging checkouts and will not work for real payments. Don't use them on a live store.",
          )}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setPendingCard(null)}>{t('Cancel')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              const kind = pendingCard;
              setPendingCard(null);
              void update((s) => void (s.cardWarningAck = true));
              if (kind) void run(kind);
            }}
          >
            {t('Fill anyway')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
