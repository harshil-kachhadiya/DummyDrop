import { vi } from 'vitest';
import { PORT_NAME, type FromFrame, type ToFrame } from '../../../src/core/messaging/protocol';
import type { FramePort, TabApi } from '../../../src/core/messaging/tab';
import { FrameSession, type PortLike } from '../../../src/core/scanner';
import { memoryKV, SettingsStore, SitesStore, type KV } from '../../../src/core/storage';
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
  panelOpen: ReturnType<typeof vi.fn>;
  closeSelf: ReturnType<typeof vi.fn>;
  /** Origin lists passed to frameAccess.request(). */
  requested: string[][];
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
    hangScan?: boolean;
    denyAccess?: boolean;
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
  const granted = new Set<string>();
  const requested: string[][] = [];
  let activeTab: TabInfo | undefined = {
    id: 1,
    ...(opts.noGrant ? {} : { url: opts.url ?? 'https://shop.example.com/signup' }),
  };
  let tabListener: ((e: TabEvent) => void) | null = null;
  const getActiveTab = vi.fn(() => Promise.resolve(activeTab));
  const env: PopupEnv = {
    getActiveTab,
    tabApi,
    settings: new SettingsStore(kv),
    sites: new SitesStore(kv),
    openOptions,
    panel: { supported: true, open: panelOpen, close: () => Promise.resolve(opts.closePanelWorks === true) },
    closeSelf,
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
    requested,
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
export const ONBOARDED = { onboarded: true };
