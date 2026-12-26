import { outcomesFrom, fieldKey, type FieldOutcome, type TrackedField } from '../fill/plan';
import type { FillRequest } from '../fill/types';
import { PORT_NAME, type FromFrame, type ToFrame } from './protocol';

/** The popup-side view of a port to one frame. */
export interface FramePort {
  postMessage(msg: ToFrame): void;
  disconnect(): void;
  onMessage: { addListener(cb: (msg: FromFrame) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

/** Browser operations the session needs (real implementation: see chromeTabApi). */
export interface TabApi {
  /** Inject the scanner into every frame; resolves to the frame ids it is (now) running in. */
  inject(tabId: number): Promise<number[]>;
  connect(tabId: number, frameId: number): FramePort;
}

export interface SessionHandlers {
  onFields(fields: TrackedField[], undoCount: number): void;
  /** The user hovers a field on the page. */
  onHover(key: string | null): void;
}

const REPLY_TIMEOUT_MS = 8000;
/** Extra time for each field to fill: a page with a thousand fields takes seconds. */
const FILL_MS_PER_FIELD = 20;
/** How often new frames are looked for. It backs off while nothing changes, so a panel left open costs almost nothing. */
export const POLL_MIN_MS = 1500;
export const POLL_MAX_MS = 8000;

interface FrameState {
  port: FramePort;
  fields: TrackedField[];
  undoCount: number;
  blocked: string[];
  /** It has told us its fields at least once. */
  reported: boolean;
}

/**
 * Owns the ports to every frame of the active tab: aggregates their fields,
 * routes highlight/fill/undo to the right frame, and keeps picking up frames
 * (iframes) that appear while the popup is open.
 */
export class TabSession {
  private frames = new Map<number, FrameState>();
  private pending = new Map<string, (msg: FromFrame | null) => void>();
  /** Frames that dropped the connection without ever answering (such as the floating window's own). */
  private silent = new Set<number>();
  private waiting = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pollMs = POLL_MIN_MS;
  private stopped = false;
  private seq = 0;

  constructor(
    private readonly api: TabApi,
    private readonly tabId: number,
    private readonly handlers: SessionHandlers,
  ) {}

  async start(): Promise<void> {
    await this.sync();
    this.schedule();
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.tick(), this.pollMs);
  }

  private async tick(): Promise<void> {
    let attached = 0;
    try {
      attached = await this.sync();
    } catch {
      /* the tab may be closing or navigating: keep trying, more slowly */
    }
    this.pollMs = attached > 0 ? POLL_MIN_MS : Math.min(Math.round(this.pollMs * 1.5), POLL_MAX_MS);
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    for (const f of this.frames.values()) {
      try {
        f.port.disconnect();
      } catch {
        /* already gone */
      }
    }
    this.frames.clear();
    this.settlePending(null);
    for (const check of [...this.waiting]) check();
  }

  get fields(): TrackedField[] {
    return this.ordered().flatMap((f) => f.fields);
  }

  /** Origins of cross-origin iframes (anywhere in the tab) that could not be scanned. */
  get blockedOrigins(): string[] {
    return [...new Set([...this.frames.values()].flatMap((f) => f.blocked))].sort();
  }

  get undoCount(): number {
    return [...this.frames.values()].reduce((n, f) => n + f.undoCount, 0);
  }

  /** Re-run injection: new frames get a scanner, existing ones are untouched. */
  async sync(): Promise<number> {
    if (this.stopped) return 0;
    const frameIds = await this.api.inject(this.tabId);
    // Stopped while injecting (quick tab switching): opening ports now would leave them open for good.
    if (this.stopped) return 0;
    let attached = 0;
    for (const frameId of frameIds) {
      if (this.frames.has(frameId)) continue;
      this.attach(frameId);
      if (!this.silent.has(frameId)) attached++;
    }
    return attached;
  }

  /** Resolves once every frame has reported and there is a field to work with, or after `timeoutMs`. */
  whenReported(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.waiting.delete(check);
        resolve();
      };
      const check = (): void => {
        const frames = [...this.frames.values()];
        const ready = frames.every((f) => f.reported) && frames.some((f) => f.fields.length > 0);
        if (this.stopped || ready) done();
      };
      const timer = setTimeout(done, timeoutMs);
      this.waiting.add(check);
      check();
    });
  }

  rescan(): void {
    for (const f of this.frames.values()) f.port.postMessage({ t: 'scan' });
  }

  highlight(key: string | null): void {
    for (const [frameId, f] of this.frames) {
      const mine = key !== null && key.startsWith(`${frameId}:`);
      f.port.postMessage({ t: 'highlight', id: mine ? key.slice(String(frameId).length + 1) : null });
    }
  }

  /** Send each frame its request; resolves once every frame answered (or timed out). */
  async fill(requests: Map<number, FillRequest>): Promise<FieldOutcome[]> {
    const outcomes: FieldOutcome[] = [];
    await Promise.all(
      [...requests].map(async ([frameId, req]) => {
        const frame = this.frames.get(frameId);
        const labelOf = (id: string): string => frame?.fields.find((f) => f.field.id === id)?.field.label ?? 'Field';
        if (!frame) {
          outcomes.push(...unreachable(req, frameId, labelOf, 'This frame is no longer available'));
          return;
        }
        const reply = await this.request(frameId, { t: 'fill', request: req }, req.requestId, 'fill-result');
        if (reply && reply.t === 'fill-result') {
          outcomes.push(...outcomesFrom(frame.fields, frameId, reply.results));
        } else {
          outcomes.push(...unreachable(req, frameId, labelOf, 'The page did not respond'));
        }
      }),
    );
    return outcomes;
  }

  /**
   * Read every frame's current field values, merged and keyed by fingerprint (later frames win on collision).
   * `skipped` counts filled-in sensitive fields that were deliberately not read.
   */
  async captureValues(): Promise<{ values: Record<string, string>; skipped: number }> {
    const requestId = `c${++this.seq}`;
    const values: Record<string, string> = {};
    let skipped = 0;
    await Promise.all(
      [...this.frames.keys()].map(async (frameId) => {
        const reply = await this.request(frameId, { t: 'captureValues', requestId }, requestId, 'captured');
        if (reply && reply.t === 'captured') {
          Object.assign(values, reply.values);
          skipped += reply.skipped;
        }
      }),
    );
    return { values, skipped };
  }

  /** The field the cursor is in, in whichever frame has the focus, with that page's seed for one-field fills. */
  async focusedField(): Promise<{ field: TrackedField; seed: number } | null> {
    const requestId = `a${++this.seq}`;
    const asks = [...this.frames.keys()].map(async (frameId) => {
      const reply = await this.request(frameId, { t: 'focused', requestId }, requestId, 'focused-result');
      if (reply?.t !== 'focused-result' || reply.id === null) throw new Error('not focused');
      const field = this.frames.get(frameId)?.fields.find((f) => f.field.id === reply.id);
      if (!field) throw new Error('unknown field');
      return { field, seed: reply.seed };
    });
    // Only one frame has the focus: don't wait for frames that never answer.
    return Promise.any(asks).catch(() => null);
  }

  /** Undo the last fill in every frame; resolves to the number of restored fields. */
  async undo(): Promise<number> {
    const requestId = `u${++this.seq}`;
    const counts = await Promise.all(
      [...this.frames].map(async ([frameId, f]) => {
        if (f.undoCount === 0) return 0;
        const reply = await this.request(frameId, { t: 'undo', requestId }, requestId, 'undo-result');
        return reply && reply.t === 'undo-result' ? reply.restored : 0;
      }),
    );
    return counts.reduce((a, b) => a + b, 0);
  }

  // ---- internals ----

  private ordered(): FrameState[] {
    return [...this.frames.entries()].sort(([a], [b]) => a - b).map(([, f]) => f);
  }

  private attach(frameId: number): void {
    let port: FramePort;
    try {
      port = this.api.connect(this.tabId, frameId);
    } catch {
      return;
    }
    const state: FrameState = { port, fields: [], undoCount: 0, blocked: [], reported: false };
    this.frames.set(frameId, state);
    port.onMessage.addListener((msg) => {
      if (msg.t === 'fields') {
        state.fields = msg.fields.map((field) => ({ key: fieldKey(frameId, field.id), frameId, field }));
        state.undoCount = msg.undoCount;
        state.blocked = msg.blockedFrames;
        state.reported = true;
        this.silent.delete(frameId);
        this.handlers.onFields(this.fields, this.undoCount);
        for (const check of [...this.waiting]) check();
      } else if (msg.t === 'hover') {
        this.handlers.onHover(msg.id === null ? null : fieldKey(frameId, msg.id));
      } else {
        this.pending.get(`${frameId}:${msg.t}:${msg.requestId}`)?.(msg);
      }
    });
    port.onDisconnect.addListener(() => {
      if (this.frames.get(frameId) === state) {
        this.frames.delete(frameId);
        // Nobody is left to answer what this frame was asked.
        this.settlePending(frameId);
        this.handlers.onFields(this.fields, this.undoCount);
        for (const check of [...this.waiting]) check();
        if (!state.reported) {
          this.silent.add(frameId);
          return;
        }
        // A frame went away (usually a navigation): look for its replacement soon.
        this.pollMs = POLL_MIN_MS;
        if (this.timer && !this.stopped) {
          clearTimeout(this.timer);
          this.schedule();
        }
      }
    });
    port.postMessage({ t: 'scan' });
  }

  /** Give up on the requests of one frame (or, with null, of all of them). */
  private settlePending(frameId: number | null): void {
    for (const [key, settle] of [...this.pending]) {
      if (frameId === null || key.startsWith(`${frameId}:`)) settle(null);
    }
  }

  private request(
    frameId: number,
    msg: ToFrame,
    requestId: string,
    replyType: 'fill-result' | 'undo-result' | 'focused-result' | 'captured',
  ): Promise<FromFrame | null> {
    const frame = this.frames.get(frameId);
    if (!frame) return Promise.resolve(null);
    const key = `${frameId}:${replyType}:${requestId}`;
    return new Promise((resolve) => {
      const timeout = setTimeout(
        () => {
          this.pending.delete(key);
          resolve(null);
        },
        REPLY_TIMEOUT_MS + (msg.t === 'fill' ? msg.request.items.length * FILL_MS_PER_FIELD : 0),
      );
      this.pending.set(key, (reply) => {
        clearTimeout(timeout);
        this.pending.delete(key);
        resolve(reply);
      });
      try {
        frame.port.postMessage(msg);
      } catch {
        clearTimeout(timeout);
        this.pending.delete(key);
        resolve(null);
      }
    });
  }
}

function unreachable(
  req: FillRequest,
  frameId: number,
  labelOf: (id: string) => string,
  reason: string,
): FieldOutcome[] {
  return req.items.map((item) => ({
    key: fieldKey(frameId, item.id),
    label: labelOf(item.id),
    status: 'skipped' as const,
    reason,
  }));
}

export { PORT_NAME };
