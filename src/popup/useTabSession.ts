import { useCallback, useEffect, useRef, useState } from 'react';
import { isSiteAllowed } from '../core/app';
import type { TrackedField } from '../core/fill';
import { classifyUrl, TabSession, type PageStatus } from '../core/messaging';
import type { SiteRules } from '../core/storage';
import type { PopupEnv, TabInfo } from './env';

export type TabStatus =
  | { kind: 'loading' }
  | { kind: 'restricted'; page: Extract<PageStatus, { ok: false }> }
  | { kind: 'blocked'; host: string }
  /** The browser hasn't given FillWink access to this tab (activeTab is granted by a click on the icon). */
  | { kind: 'needs-grant' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; scanning: boolean };

const FIRST_SCAN_GRACE_MS = 1200;

/** Live data for one (tab, attempt). Stale snapshots from an earlier attempt are ignored by `owner`. */
interface Snapshot {
  owner: string;
  fields: TrackedField[];
  undoCount: number;
  scanned: boolean;
  error: string | null;
  hoverKey: string | null;
  blocked: string[];
  grantNeeded: boolean;
}

/** Shared so an empty page doesn't hand consumers a new array on every render. */
const NO_FIELDS: TrackedField[] = [];
const NO_ORIGINS: string[] = [];

const blank = (owner: string): Snapshot => ({
  owner,
  fields: NO_FIELDS,
  undoCount: 0,
  scanned: false,
  error: null,
  hoverKey: null,
  blocked: NO_ORIGINS,
  grantNeeded: false,
});

function hostOf(url: string | undefined): string | null {
  try {
    return url ? new URL(url).hostname : null;
  } catch {
    return null;
  }
}

const NO_ACCESS = /cannot access|permission|extensions gallery|error page/i;

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (NO_ACCESS.test(msg)) {
    return "FillWink couldn't access this page. Reload the page, then try again.";
  }
  if (/no tab|frame with id|closed|disconnected/i.test(msg)) {
    return 'The page changed while scanning. Try again.';
  }
  return 'Something went wrong while scanning this page. Try again.';
}

/**
 * Finds the active tab, decides whether FillWink may run there, and keeps a
 * live TabSession (fields, undo state, page hover) for as long as the popup is open.
 */
export function useTabSession(env: PopupEnv, rules: SiteRules | null) {
  const [tab, setTab] = useState<TabInfo | 'none' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const sessionRef = useRef<TabSession | null>(null);
  const tabIdRef = useRef<number | undefined>(undefined);
  const needsGrantRef = useRef(false);

  // Side panel: follow the user to another tab, and re-scan when the tab loads a new page.
  useEffect(() => {
    if (!env.onTabChange) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = env.onTabChange((e) => {
      if ((e.kind === 'navigating' || e.kind === 'loaded') && e.tabId !== tabIdRef.current) return; // a background tab
      // A click on an already-readable tab changes nothing; only a blocked one needs a fresh look.
      if (e.kind === 'granted' && !needsGrantRef.current) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setAttempt((n) => n + 1), e.kind === 'activated' || e.kind === 'granted' ? 60 : 450);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [env]);

  useEffect(() => {
    let alive = true;
    env
      .getActiveTab()
      .then((t) => alive && setTab(t ?? 'none'))
      .catch(() => alive && setTab('none'));
    return () => {
      alive = false;
    };
  }, [env, attempt]);

  const tabInfo = tab && tab !== 'none' ? tab : null;
  const page = tab === null ? null : classifyUrl(tabInfo?.url, tabInfo?.fileAccess);
  const host = hostOf(tabInfo?.url);
  const allowed = host === null || rules === null ? null : isSiteAllowed(rules, host);
  const shouldRun = Boolean(tabInfo && page?.ok && allowed === true);
  const tabId = tabInfo?.id;
  const owner = `${tabId ?? 'x'}:${attempt}`;
  useEffect(() => {
    tabIdRef.current = tabId;
  }, [tabId]);

  useEffect(() => {
    if (!shouldRun || tabId === undefined) return;
    let alive = true;
    const patch = (change: Partial<Snapshot>): void =>
      setSnap((prev) => ({ ...(prev && prev.owner === owner ? prev : blank(owner)), ...change }));
    const session = new TabSession(env.tabApi, tabId, {
      onFields: (fields, undoCount) =>
        alive && patch({ fields, undoCount, scanned: true, blocked: session.blockedOrigins }),
      onHover: (hoverKey) => alive && patch({ hoverKey }),
    });
    sessionRef.current = session;
    session.start().catch((err: unknown) => {
      if (!alive) return;
      const msg = err instanceof Error ? err.message : String(err);
      // Access ends when the page navigates; that is a state to explain, not an error.
      if (NO_ACCESS.test(msg)) patch({ grantNeeded: true, scanned: true });
      else patch({ error: friendlyError(err), scanned: true });
    });
    const grace = setTimeout(() => alive && patch({ scanned: true }), FIRST_SCAN_GRACE_MS);
    return () => {
      alive = false;
      clearTimeout(grace);
      session.stop();
      sessionRef.current = null;
    };
  }, [env, shouldRun, tabId, owner]);

  const cur = snap && snap.owner === owner ? snap : blank(owner);

  let status: TabStatus;
  if (tab === null || rules === null) status = { kind: 'loading' };
  else if (tabInfo && tabInfo.url === undefined) status = { kind: 'needs-grant' };
  else if (cur.grantNeeded) status = { kind: 'needs-grant' };
  else if (page && !page.ok) status = { kind: 'restricted', page };
  else if (allowed === false && host) status = { kind: 'blocked', host };
  else if (cur.error) status = { kind: 'error', message: cur.error };
  else status = { kind: 'ready', scanning: !cur.scanned };

  // Which cross-origin frames still need the user's permission (already-granted ones are skipped).
  const blockedKey = cur.blocked.join('|');
  const [access, setAccess] = useState<{ key: string; origins: string[] }>({ key: '', origins: [] });
  useEffect(() => {
    if (blockedKey === '') return;
    let alive = true;
    const origins = blockedKey.split('|');
    void Promise.all(origins.map(async (o) => [o, await env.frameAccess.has(o).catch(() => false)] as const)).then(
      (rows) => alive && setAccess({ key: blockedKey, origins: rows.filter(([, has]) => !has).map(([o]) => o) }),
    );
    return () => {
      alive = false;
    };
  }, [env, blockedKey]);
  const needAccess = access.key === blockedKey ? access.origins : NO_ORIGINS;

  /** Ask for access to the blocked frames. Call directly from a click handler. */
  const requestFrameAccess = useCallback(async (): Promise<boolean> => {
    const granted = await env.frameAccess.request(needAccess).catch(() => false);
    if (granted) {
      // Inject into the newly permitted frames, then pick up their fields.
      await sessionRef.current?.sync().catch(() => undefined);
      sessionRef.current?.rescan();
      setAccess({ key: blockedKey, origins: [] });
    }
    return granted;
  }, [env, needAccess, blockedKey]);

  useEffect(() => {
    needsGrantRef.current = status.kind === 'needs-grant';
  }, [status.kind]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const rescan = useCallback(() => {
    setSnap((prev) => (prev ? { ...prev, scanned: false } : prev));
    sessionRef.current?.rescan();
    setTimeout(() => setSnap((prev) => (prev ? { ...prev, scanned: true } : prev)), FIRST_SCAN_GRACE_MS);
  }, []);
  const getSession = useCallback(() => sessionRef.current, []);

  return {
    status,
    tabId,
    host,
    fields: cur.fields,
    undoCount: cur.undoCount,
    hoverKey: cur.hoverKey,
    needAccess,
    requestFrameAccess,
    getSession,
    retry,
    rescan,
  };
}
