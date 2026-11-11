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
  resolveChoices,
  sitePattern,
  targetsCardFields,
  unsure,
  WHATS_NEW_URL,
  wordingKey,
  type ModeOverride,
} from '../core/app';
import type { TrackedField } from '../core/fill';
import { DEFAULT_PASSWORD_RULES } from '../core/generators';
import { normalizeHost } from '../core/storage';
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

const HOVER_DELAY_MS = 50;

export function PopupApp({ env, variant = 'popup' }: { env: PopupEnv; variant?: Variant }) {
  const { settings, update } = useSettings(env.settings);
  const profile = settings ? activeProfile(settings) : null;
  const sites = useSites(env.sites);
  const learned = useLearned(env.learned);
  useTheme(settings?.theme);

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
  const siteKey = host ? normalizeHost(host) : null;
  const remembered = siteKey ? sites[siteKey] : undefined;
  const customFields = useMemo(() => settings?.customFields ?? [], [settings?.customFields]);
  // What each field will be filled as: your remembered choice, else your own field matched by keyword, else detection.
  const choices = useMemo(
    () => resolveChoices(fields, remembered, customFields, learned),
    [fields, remembered, customFields, learned],
  );
  /** A field settled by wording you taught DummyDrop on other sites (not by this site's own memory). */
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
  const [override, setOverride] = useState<ModeOverride>('settings');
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
    (t: Omit<ToastData, 'id'>) => {
      setToast({ ...t, id: ++toastId.current });
      say([t.headline, t.detail].filter(Boolean).join('. '));
    },
    [say],
  );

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
      // for fields DummyDrop was unsure about are taught; taking a choice back forgets it.
      const wording = wordingKey(tf.field.label);
      if (wording && !isCustomChoice(type)) {
        const teach = unsure(tf) && !backToDetected && type !== 'unknown' ? type : null;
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
        : fillAllKeys(fields, choices, settings?.unknownFieldFill !== 'skip', profile?.recorded),
    [selected, fields, choices, settings?.unknownFieldFill, profile?.recorded],
  );

  const run = useCallback(
    async (kind: FillKind) => {
      const s = getSession();
      if (!s || !settings) return;
      const keys = keysFor(kind);
      if (keys.size === 0) {
        showToast({ tone: 'none', headline: 'Nothing to fill', detail: 'Tick at least one field first.' });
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
          useProfile: kind === 'profile',
        });
        const map: Record<string, RowOutcome> = {};
        for (const o of res.outcomes) map[o.key] = { status: o.status, ...(o.reason ? { reason: o.reason } : {}) };
        setOutcomes(map);
        const { summary } = res;
        if (summary.filled > 0) void update((s) => void (s.fillCount += 1));
        showToast({
          tone: summary.tone,
          headline: summary.filled === 0 ? 'Nothing was filled' : summary.headline,
          ...(summary.detail ? { detail: summary.detail } : {}),
          undo: summary.filled > 0,
        });
      } catch {
        showToast({ tone: 'none', headline: "Couldn't fill this page", detail: 'Reload the page and try again.' });
      } finally {
        setBusy(false);
      }
    },
    [getSession, settings, keysFor, choices, override, showToast, update],
  );

  /** Type the code you received once, and it goes into the code field, or one character per box. */
  const fillCode = useCallback(async () => {
    const s = getSession();
    if (!s || !settings || !otp) return;
    const parsed = codeValues(code, otp);
    if (!parsed.ok) {
      showToast({ tone: 'none', headline: "Couldn't use that code", detail: parsed.message });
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
        headline: summary.filled === 0 ? 'The code was not entered' : 'Verification code entered',
        ...(summary.detail ? { detail: summary.detail } : {}),
        undo: summary.filled > 0,
      });
      if (summary.filled > 0) setCode('');
    } catch {
      showToast({ tone: 'none', headline: "Couldn't enter the code", detail: 'Reload the page and try again.' });
    } finally {
      setBusy(false);
    }
  }, [getSession, settings, otp, code, choices, showToast, update]);

  const requestFill = useCallback(
    (kind: FillKind) => {
      if (!settings) return;
      // One-time reminder before card fields are touched.
      if (!settings.cardWarningAck && targetsCardFields(fields, keysFor(kind), choices)) {
        setPendingCard(kind);
        return;
      }
      void run(kind);
    },
    [settings, fields, keysFor, choices, run],
  );

  // ---- recording: capture what the user types into the page, into the active profile ----
  const [recording, setRecording] = useState(false);
  const toggleRecording = useCallback(() => {
    if (!recording) {
      if (!profile) {
        showToast({
          tone: 'none',
          headline: 'Choose a profile first',
          detail: 'Recording saves into the active profile.',
        });
        return;
      }
      setRecording(true);
      showToast({
        tone: 'info',
        headline: 'Recording started',
        detail:
          variant === 'popup'
            ? 'The popup closes when you click the page. Keep DummyDrop open (pin it) to record.'
            : 'Fill in the page yourself, then press Stop recording. Passwords and card details are never saved.',
      });
      return;
    }
    setRecording(false);
    const s = getSession();
    const p = profile;
    if (!s || !p) return;
    void s.captureValues().then(({ values, skipped }) => {
      const n = Object.keys(values).length;
      const note = skipped > 0 ? ` ${skipped} sensitive ${skipped === 1 ? 'field was' : 'fields were'} not saved.` : '';
      if (n === 0) {
        showToast({
          tone: 'none',
          headline: 'Nothing was recorded',
          detail: `No ordinary fields had a value on the page.${note}`,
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
      void update((draft) => {
        const dp = draft.profiles.find((x) => x.id === p.id);
        if (!dp) return;
        dp.recorded = { ...dp.recorded, ...values };
        dp.values = { ...dp.values, ...boxes };
      });
      showToast({
        tone: 'success',
        headline: `Saved ${n} ${n === 1 ? 'value' : 'values'}`,
        detail: `Added to “${p.name}”${boxCount > 0 ? `, and ${boxCount} to its fields` : ''}.${note}`,
      });
    });
  }, [
    recording,
    profile,
    getSession,
    update,
    showToast,
    variant,
    fields,
    choices,
    settings?.locale,
    settings?.password,
  ]);

  const undo = useCallback(async () => {
    const s = getSession();
    if (!s) return;
    const n = await s.undo();
    setOutcomes({});
    showToast({
      tone: 'info',
      headline: n > 0 ? `Restored ${n} ${n === 1 ? 'field' : 'fields'}` : 'Nothing to undo',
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
          headline: `No longer always active on ${host}`,
          detail: 'Click the icon on a page there to use it again.',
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
            ? { tone: 'info', headline: `Active on ${host}`, detail: 'No need to click the icon again on this site.' }
            : {
                tone: 'none',
                headline: 'Access was not granted',
                detail: 'DummyDrop still works when you click its icon on a page.',
              },
        );
      })
      .catch(() =>
        showToast({
          tone: 'none',
          headline: "Couldn't add this site",
          detail: 'DummyDrop still works when you click its icon on a page.',
        }),
      );
  };

  // Pin / unpin: keep DummyDrop open in the docked side panel instead of the popup.
  const togglePin = (): void => {
    if (!settings) return;
    const floating = settings.openStyle === 'floating';
    const where = floating ? 'the floating window' : 'the side panel';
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
            headline: `Couldn't open ${where}`,
            detail: 'Your browser may not support it. DummyDrop will keep using the popup.',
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
              headline: 'The icon opens the popup again',
              detail: 'Close this panel with the ✕ at the top of the side panel.',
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
        title="Click the DummyDrop icon on this page"
        message="The browser gives DummyDrop access to a page only when you click its toolbar icon (or press Alt+Shift+F) on that page. On sites you use often, turn on the shield button once to skip this. Chrome's own pages and the web store can't be scanned."
      >
        <Button onClick={() => env.openOptions('access')}>Always-on sites</Button>
      </StateView>
    );
  } else if (status.kind === 'restricted') {
    body = (
      <StateView
        tone={status.page.kind === 'restricted' || status.page.kind === 'none' ? 'neutral' : 'warn'}
        icon={<AlertIcon size={22} />}
        title={status.page.title}
        message={status.page.message}
      />
    );
  } else if (status.kind === 'blocked') {
    body = (
      <StateView
        icon={<BanIcon size={22} />}
        title={`DummyDrop is off for ${status.host}`}
        message="This site is excluded in your site rules. You can turn it back on any time in settings."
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
          Allow on this site
        </Button>
        <Button onClick={() => env.openOptions()}>Site rules</Button>
      </StateView>
    );
  } else if (status.kind === 'error') {
    body = (
      <StateView tone="danger" icon={<AlertIcon size={22} />} title="Couldn't scan this page" message={status.message}>
        <Button variant="primary" onClick={retry}>
          Try again
        </Button>
      </StateView>
    );
  } else if (fields.length === 0) {
    body = (
      <StateView
        icon={<SearchIcon size={22} />}
        title="No form fields found"
        message="DummyDrop also looks inside iframes and shadow DOM, and picks up forms that appear after the page loads."
      >
        <Button variant="primary" onClick={rescan}>
          <RefreshIcon size={14} />
          Scan again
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
        <ul role="list" aria-label="Detected fields" className="m-0 list-none p-0">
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
          <span className="text-sm font-semibold tracking-tight">DummyDrop</span>
          {host && <span className="max-w-[160px] truncate text-xs text-muted">{host}</span>}
        </div>
        <div className="flex items-center">
          {pattern && status.kind === 'ready' && (
            <IconButton
              label={siteOn ? `Stop keeping DummyDrop active on ${host}` : `Keep DummyDrop active on ${host}`}
              aria-pressed={siteOn}
              onClick={toggleSite}
              className={siteOn ? 'bg-accent-soft text-accent-text' : ''}
            >
              <ShieldIcon size={15} />
            </IconButton>
          )}
          {(settings.openStyle === 'floating' ? env.floating.supported : env.panel.supported) && (
            <IconButton
              label={`${settings.keepOpen ? 'Unpin from' : 'Keep open in'} ${settings.openStyle === 'floating' ? 'floating window' : 'side panel'}`}
              aria-pressed={settings.keepOpen}
              onClick={togglePin}
              className={settings.keepOpen ? 'bg-accent-soft text-accent-text' : ''}
            >
              <PinIcon size={15} />
            </IconButton>
          )}
          <IconButton label="Open settings" onClick={() => env.openOptions()}>
            <SettingsIcon size={16} />
          </IconButton>
        </div>
      </header>

      {hasFields && (
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="-ml-2" onClick={toggleAll}>
              {allSelected ? 'Select none' : 'Select all'}
            </Button>
            <span className="text-xs text-muted" data-testid="count">
              {selected.size} of {fields.length} selected
            </span>
          </div>
          <div className="flex items-center gap-1">
            <select
              aria-label="Data source for this fill"
              value={override}
              onChange={(e) => setOverride(e.target.value as ModeOverride)}
              className="h-7 rounded-md border border-line bg-bg px-1.5 text-xs"
            >
              {SOURCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <IconButton label="Scan again" className="h-7 w-7" onClick={rescan}>
              <RefreshIcon size={14} />
            </IconButton>
          </div>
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

      {toast && <Toast toast={toast} onUndo={() => void undo()} onDismiss={() => setToast(null)} />}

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
                aria-label="Verification code"
                placeholder={otp.split ? `${otp.keys.length}-character code` : 'Verification code'}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                spellCheck={false}
                className="h-8 min-w-0 flex-1 rounded-md border border-line bg-bg px-2.5 text-[13px]"
              />
              <Button type="submit" size="sm" disabled={!ready || busy || code.trim() === ''}>
                Fill code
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
              Fill selected{selected.size > 0 ? ` (${selected.size})` : ''}
            </Button>
            <Button disabled={!ready || busy || !hasFields} onClick={() => requestFill('all')}>
              Fill all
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
                Undo last fill
              </Button>
              <IconButton
                label="Fill again with a new identity"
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
                  aria-label="Active profile"
                  value={settings.activeProfileId ?? ''}
                  onChange={(e) => {
                    // Read the value now: a controlled select has reverted by the time the async update runs.
                    const id = e.target.value || null;
                    void update((s) => void (s.activeProfileId = id));
                  }}
                  className="h-7 max-w-[120px] rounded-md border border-line bg-bg px-1.5 text-xs"
                >
                  <option value="">No profile</option>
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
                  title={profile ? `Fill everything with “${profile.name}”` : 'Choose a profile first'}
                >
                  Fill profile
                </Button>
                <Button
                  size="sm"
                  variant={recording ? 'danger' : 'secondary'}
                  disabled={!ready || (!recording && !profile)}
                  onClick={toggleRecording}
                  title={
                    recording
                      ? 'Stop recording and save what you typed into the profile'
                      : profile
                        ? `Record what you fill in by hand into “${profile.name}”`
                        : 'Choose a profile first'
                  }
                >
                  <RecordIcon size={12} />
                  {recording ? 'Stop recording' : 'Record'}
                </Button>
              </div>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => env.openOptions()}>
                Create a profile
              </Button>
            )}
          </div>
        </footer>
      )}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        <span key={announcement.n}>{announcement.text}</span>
      </div>

      <Dialog open={pendingCard !== null} onClose={() => setPendingCard(null)} title="Test card numbers only">
        <p className="m-0 mt-2 text-[13px] leading-relaxed text-muted">
          DummyDrop fills card fields with well-known <strong className="text-ink">test</strong> numbers such as 4111
          1111 1111 1111. They are meant for sandbox and staging checkouts and will not work for real payments.
          Don&apos;t use them on a live store.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setPendingCard(null)}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              const kind = pendingCard;
              setPendingCard(null);
              void update((s) => void (s.cardWarningAck = true));
              if (kind) void run(kind);
            }}
          >
            Fill anyway
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
