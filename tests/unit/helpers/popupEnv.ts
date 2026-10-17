import { vi } from 'vitest';
import { PORT_NAME, type FromFrame, type ToFrame } from '../../../src/core/messaging/protocol';
import type { FramePort, TabApi } from '../../../src/core/messaging/tab';
import { FrameSession, type PortLike } from '../../../src/core/scanner';
import { LearnedStore, memoryKV, SettingsStore, SitesStore, type KV } from '../../../src/core/storage';
import type { PopupEnv, TabEvent, TabInfo } from '../../../src/popup/env';

function linkedPorts() {
  const toFrame: ((m: ToFrame) => void)[] = [];
  const toPopup: ((m: FromFrame) => void)[] = [];
  const popupDisc: (() => void)[] = [];
  const frameDisc: (() => void)[] = [];
  const copy = <T>(m: T): T => JSON.parse(JSON.stringify(m)) as T;
  const popup: FramePort = {
    postMessage: (m) => queueMicrotask(() => toFrame.forEach((cb) => cb(copy(m)))),
    disconnect: () => frameDisc.forEach((cb) => cb()),
    onMessage: { addListener: (cb) => void toPopup.push(cb) },
    onDisconnect: { addListener: (cb) => void popupDisc.push(cb) },
  };
  const frame: PortLike = {
    name: PORT_NAME,
    postMessage: (m) => queueMicrotask(() => toPopup.forEach((cb) => cb(copy(m)))),
    onMessage: { addListener: (cb) => void toFrame.push(cb) },
    onDisconnect: { addListener: (cb) => void frameDisc.push(cb) },
  };
  return { popup, frame };
}

export interface TestEnv {
  /** The web page the popup is acting on (an iframe document, separate from the popup's own DOM). */
  page: Document;
  env: PopupEnv;
  kv: KV;
  openOptions: ReturnType<typeof vi.fn>;
  /** Pages the popup asked to open in a new tab. */
  openUrl: ReturnType<typeof vi.fn>;
  panelOpen: ReturnType<typeof vi.fn>;
  floatingOpen: ReturnType<typeof vi.fn>;
  floatingCommands: { cmd: string; on?: boolean }[];
  closeSelf: ReturnType<typeof vi.fn>;
  /** Origin lists passed to frameAccess.request(). */
  requested: string[][];
  siteGrants: Set<string>;
  siteRequests: string[][];
  getActiveTab: ReturnType<typeof vi.fn>;
  setActiveTab(tab: TabInfo | undefined): void;
  emitTab(e: TabEvent): void;
  destroy(): void;
}

/**
 * A popup environment wired to the jsdom document through the real
 * FrameSession and message protocol (as the real scanner would be).
 */
export function createTestEnv(
  opts: {
    html?: string;
    url?: string;
    kv?: KV;
    settings?: Record<string, unknown>;
    /** The store review page (empty: the review prompt is off). */
    reviewUrl?: string;
    hangScan?: boolean;
    denyAccess?: boolean;
    /** Refuse "keep active on this site" requests. */
    denySite?: boolean;
    /** Patterns already granted (for example the current site). */
    siteGrants?: string[];
    /** Simulate the side panel: tab-change events are delivered, and `panel.close` can succeed. */
    panel?: boolean;
    closePanelWorks?: boolean;
    /** The panel's first active tab has no readable URL (no activeTab grant yet). */
    noGrant?: boolean;
  } = {},
): TestEnv {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  const page = frame.contentDocument as Document;
  page.body.innerHTML = opts.html ?? '';
  // jsdom has no layout engine: the iframe window needs its own stub.
  (page.defaultView as unknown as { Element: typeof Element }).Element.prototype.scrollIntoView = () => undefined;
  const kv = opts.kv ?? memoryKV(opts.settings ? { 'dd:settings': opts.settings } : {});
  let onConnect: ((p: PortLike) => void) | null = null;
  const session = new FrameSession(
    page,
    { onConnect: { addListener: (cb) => void (onConnect = cb), removeListener: () => undefined } },
    { checkLayout: false, debounceMs: 20 },
  );
  const tabApi: TabApi = {
    inject: () => (opts.hangScan ? new Promise<number[]>(() => undefined) : Promise.resolve([0])),
    connect: () => {
      const { popup, frame } = linkedPorts();
      onConnect?.(frame);
      return popup;
    },
  };
  const openOptions = vi.fn();
  const panelOpen = vi.fn(() => Promise.resolve());
  const closeSelf = vi.fn();
  const floatingOpen = vi.fn(() => Promise.resolve());
  const floatingCommands: { cmd: string; on?: boolean }[] = [];
  const granted = new Set<string>();
  const requested: string[][] = [];
  const siteGrants = new Set<string>(opts.siteGrants ?? []);
  const siteRequests: string[][] = [];
  const siteListeners = new Set<() => void>();
  const siteChanged = (): void => siteListeners.forEach((cb) => cb());
  let activeTab: TabInfo | undefined = {
    id: 1,
    ...(opts.noGrant ? {} : { url: opts.url ?? 'https://shop.example.com/signup' }),
  };
  let tabListener: ((e: TabEvent) => void) | null = null;
  const openUrl = vi.fn();
  const getActiveTab = vi.fn(() => Promise.resolve(activeTab));
  const env: PopupEnv = {
    getActiveTab,
    tabApi,
    settings: new SettingsStore(kv),
    sites: new SitesStore(kv),
    learned: new LearnedStore(kv),
    version: TEST_VERSION,
    reviewUrl: opts.reviewUrl ?? '',
    openUrl,
    openOptions,
    panel: { supported: true, open: panelOpen, close: () => Promise.resolve(opts.closePanelWorks === true) },
    closeSelf,
    floating: {
      supported: true,
      open: floatingOpen,
      command: (cmd, on) => void floatingCommands.push({ cmd, ...(on === undefined ? {} : { on }) }),
    },
    siteAccess: {
      has: (p) => Promise.resolve(siteGrants.has(p)),
      request: (patterns) => {
        siteRequests.push(patterns);
        if (opts.denySite) return Promise.resolve(false);
        patterns.forEach((p) => siteGrants.add(p));
        siteChanged();
        return Promise.resolve(true);
      },
      remove: (patterns) => {
        patterns.forEach((p) => siteGrants.delete(p));
        siteChanged();
        return Promise.resolve(true);
      },
    },
    onSiteAccessChange: (cb) => {
      siteListeners.add(cb);
      return () => siteListeners.delete(cb);
    },
    ...(opts.panel
      ? {
          onTabChange: (cb: (e: TabEvent) => void) => {
            tabListener = cb;
            return () => {
              tabListener = null;
            };
          },
        }
      : {}),
    frameAccess: {
      has: (origin) => Promise.resolve(granted.has(origin)),
      request: (origins) => {
        requested.push(origins);
        if (opts.denyAccess) return Promise.resolve(false);
        origins.forEach((o) => granted.add(o));
        return Promise.resolve(true);
      },
    },
  };
  return {
    page,
    env,
    kv,
    openOptions,
    panelOpen,
    closeSelf,
    openUrl,
    floatingOpen,
    floatingCommands,
    requested,
    siteGrants,
    siteRequests,
    getActiveTab,
    setActiveTab: (t) => {
      activeTab = t;
    },
    emitTab: (e) => tabListener?.(e),
    destroy: () => {
      session.destroy();
      frame.remove();
    },
  };
}

/** Settings that skip the first-run onboarding. */
/** The version the test popup reports, and the one an onboarded user has already seen the news for. */
export const TEST_VERSION = '9.9.9';
export const ONBOARDED = { onboarded: true, lastSeenVersion: TEST_VERSION };
