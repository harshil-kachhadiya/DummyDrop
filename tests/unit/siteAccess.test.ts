import { describe, expect, it } from 'vitest';
import {
  describeGrants,
  hostnameOf,
  isScannableUrl,
  parseSiteInput,
  sitePattern,
  sitePatterns,
} from '../../src/core/app';
import { POLL_MAX_MS, POLL_MIN_MS, TabSession, type FramePort, type TabApi } from '../../src/core/messaging/tab';
import { classifyUrl } from '../../src/core/messaging';
import type { FillRequest } from '../../src/core/fill';
import type { FromFrame, ToFrame } from '../../src/core/messaging/protocol';
import { vi } from 'vitest';

describe('site access helpers', () => {
  it('builds a pattern covering http and https for exactly one host', () => {
    expect(sitePattern('Example.COM')).toBe('*://example.com/*');
    expect(sitePattern(' shop.example.com ')).toBe('*://shop.example.com/*');
  });

  it('knows which URLs can be scanned', () => {
    expect(isScannableUrl('https://example.com/a')).toBe(true);
    expect(isScannableUrl('http://localhost:3000/')).toBe(true);
    for (const u of ['chrome://extensions', 'file:///C:/x.html', 'about:blank', 'not a url', '', undefined]) {
      expect(isScannableUrl(u)).toBe(false);
    }
    expect(hostnameOf('https://WWW.Example.com:8443/x')).toBe('www.example.com');
    expect(hostnameOf('nope')).toBeNull();
  });

  it('lists only per-site grants, labelling single-scheme (iframe) ones separately', () => {
    const rows = describeGrants([
      '*://example.com/*',
      'https://pay.example.net/*',
      '<all_urls>',
      '*://*/*',
      'https://*/*',
      '*://*.example.org/*',
      'garbage',
    ]);
    expect(rows).toEqual([
      { pattern: '*://example.com/*', label: 'example.com', kind: 'site' },
      { pattern: 'https://pay.example.net/*', label: 'https://pay.example.net', kind: 'frame' },
    ]);
  });

  it('validates a typed site and accepts pasted URLs', () => {
    expect(parseSiteInput('https://WWW.Shop.example.com/cart?x=1')).toEqual({ ok: true, host: 'shop.example.com' });
    expect(parseSiteInput('example.com')).toEqual({ ok: true, host: 'example.com' });
    expect(parseSiteInput('localhost')).toEqual({ ok: true, host: 'localhost' });
    for (const bad of ['', '   ', 'not a site', '*.example.com', 'nodots', 'a..b']) {
      const r = parseSiteInput(bad);
      expect(r.ok, bad).toBe(false);
    }
  });
});

describe('TabSession polling', () => {
  function fakePort(): { port: FramePort; fire: (m: FromFrame) => void; drop: () => void } {
    const msg: ((m: FromFrame) => void)[] = [];
    const disc: (() => void)[] = [];
    return {
      port: {
        postMessage: () => undefined,
        disconnect: () => undefined,
        onMessage: { addListener: (cb) => void msg.push(cb) },
        onDisconnect: { addListener: (cb) => void disc.push(cb) },
      },
      fire: (m) => msg.forEach((cb) => cb(m)),
      drop: () => disc.forEach((cb) => cb()),
    };
  }

  it('backs off while nothing changes and speeds up again when a frame appears or goes away', async () => {
    vi.useFakeTimers();
    try {
      const ports: ReturnType<typeof fakePort>[] = [];
      let frames = [0];
      const inject = vi.fn(() => Promise.resolve(frames));
      const api: TabApi = {
        inject,
        connect: () => {
          const p = fakePort();
          ports.push(p);
          return p.port;
        },
      };
      const session = new TabSession(api, 1, { onFields: () => undefined, onHover: () => undefined });
      await session.start();
      expect(inject).toHaveBeenCalledTimes(1);

      // Nothing new: gaps grow 1.5s -> 2.25s -> 3.4s ... up to the cap.
      const gaps: number[] = [];
      let last = Date.now();
      for (let i = 0; i < 9; i++) {
        const before = inject.mock.calls.length;
        while (inject.mock.calls.length === before) await vi.advanceTimersByTimeAsync(250);
        gaps.push(Date.now() - last);
        last = Date.now();
      }
      expect(gaps[0]).toBeGreaterThanOrEqual(POLL_MIN_MS);
      expect(gaps[0]).toBeLessThan(POLL_MIN_MS + 500);
      expect(gaps.at(-1)).toBeGreaterThanOrEqual(POLL_MAX_MS);
      expect(gaps.at(-1)).toBeLessThanOrEqual(POLL_MAX_MS + 500);
      expect(gaps.every((g, i) => i === 0 || g >= (gaps[i - 1] as number) - 250)).toBe(true);

      // A frame disappears (navigation): the next look comes quickly.
      ports[0]!.fire({ t: 'fields', fields: [], undoCount: 0, blockedFrames: [] });
      ports[0]!.drop();
      const callsBefore = inject.mock.calls.length;
      await vi.advanceTimersByTimeAsync(POLL_MIN_MS + 100);
      expect(inject.mock.calls.length).toBeGreaterThan(callsBefore);
      expect(ports).toHaveLength(2); // and the replacement frame was attached

      // A new iframe appears: polling resets to the fast rate.
      frames = [0, 7];
      while (ports.length < 3) await vi.advanceTimersByTimeAsync(500);
      const c2 = inject.mock.calls.length;
      await vi.advanceTimersByTimeAsync(POLL_MIN_MS + 100);
      expect(inject.mock.calls.length).toBeGreaterThan(c2);

      session.stop();
      const done = inject.mock.calls.length;
      await vi.advanceTimersByTimeAsync(POLL_MAX_MS * 2);
      expect(inject.mock.calls.length).toBe(done); // stopped for good
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('TabSession with frames that come, go or stay silent', () => {
  type Listener<T> = (arg: T) => void;
  function harness(frameIds: number[]) {
    const ports = new Map<number, { say: (m: FromFrame) => void; drop: () => void; sent: ToFrame[] }>();
    const api: TabApi = {
      inject: () => Promise.resolve(frameIds),
      connect: (_tab, frameId) => {
        const onMessage: Listener<FromFrame>[] = [];
        const onDisconnect: Listener<void>[] = [];
        const sent: ToFrame[] = [];
        ports.set(frameId, {
          say: (m) => onMessage.forEach((cb) => cb(m)),
          drop: () => onDisconnect.forEach((cb) => cb()),
          sent,
        });
        return {
          postMessage: (m) => void sent.push(m),
          disconnect: () => undefined,
          onMessage: { addListener: (cb) => void onMessage.push(cb) },
          onDisconnect: { addListener: (cb) => void onDisconnect.push(cb) },
        };
      },
    };
    const session = new TabSession(api, 1, { onFields: () => undefined, onHover: () => undefined });
    return { session, ports };
  }
  const report = (fields: unknown[]): FromFrame =>
    ({ t: 'fields', fields, undoCount: 0, blockedFrames: [] }) as unknown as FromFrame;
  const FIELD = { id: 'a1', label: 'City', fingerprint: 'text|n:city' };

  it('waits for every frame before a shortcut decides what to fill', async () => {
    const { session, ports } = harness([0, 5]);
    await session.start();
    let ready = false;
    const wait = session.whenReported(5000).then(() => (ready = true));
    ports.get(0)!.say(report([FIELD]));
    await Promise.resolve();
    expect(ready).toBe(false);
    ports.get(5)!.say(report([]));
    await wait;
    expect(session.fields).toHaveLength(1);
    session.stop();
  });

  it('does not wait for a frame that went away', async () => {
    const { session, ports } = harness([0, 5]);
    await session.start();
    const wait = session.whenReported(60_000);
    ports.get(0)!.say(report([FIELD]));
    ports.get(5)!.drop();
    await wait;
    session.stop();
  });

  it('answers a fill at once when the page is left halfway', async () => {
    const { session, ports } = harness([0]);
    await session.start();
    ports.get(0)!.say(report([FIELD]));
    const request = { requestId: 'r1', items: [{ id: 'a1' }] } as unknown as FillRequest;
    const filling = session.fill(new Map([[0, request]]));
    ports.get(0)!.drop();
    expect(await filling).toEqual([
      expect.objectContaining({ status: 'skipped', label: 'City', reason: 'The page did not respond' }),
    ]);
    session.stop();
  });
});

describe('pages and sites', () => {
  it('fills local files only once the user allowed it, and explains how otherwise', () => {
    expect(classifyUrl('file:///C:/form.html')).toMatchObject({ ok: false, kind: 'file' });
    expect(classifyUrl('file:///C:/form.html', true)).toEqual({ ok: true });
  });

  it('asks for a site with and without www, and only once for addresses and localhost', () => {
    expect(sitePatterns('www.example.org')).toEqual(['*://example.org/*', '*://www.example.org/*']);
    expect(sitePatterns('localhost')).toEqual(['*://localhost/*']);
    expect(sitePatterns('192.168.1.5')).toEqual(['*://192.168.1.5/*']);
  });
});
