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
const REINJECT_MS = 1500;

interface FrameState {
  port: FramePort;
  fields: TrackedField[];
  undoCount: number;
  blocked: string[];
}

/**
 * Owns the ports to every frame of the active tab: aggregates their fields,
 * routes highlight/fill/undo to the right frame, and keeps picking up frames
 * (iframes) that appear while the popup is open.
 */
export class TabSession {
  private frames = new Map<number, FrameState>();
  private pending = new Map<string, (msg: FromFrame, frameId: number) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private seq = 0;

  constructor(
    private readonly api: TabApi,
    private readonly tabId: number,
    private readonly handlers: SessionHandlers,
  ) {}

  async start(): Promise<void> {
    await this.sync();
    this.timer = setInterval(() => void this.sync().catch(() => undefined), REINJECT_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    for (const f of this.frames.values()) {
      try {
        f.port.disconnect();
      } catch {
        /* already gone */
      }
    }
    this.frames.clear();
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
  async sync(): Promise<void> {
    if (this.stopped) return;
    const frameIds = await this.api.inject(this.tabId);
    for (const frameId of frameIds) if (!this.frames.has(frameId)) this.attach(frameId);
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
    const state: FrameState = { port, fields: [], undoCount: 0, blocked: [] };
    this.frames.set(frameId, state);
    port.onMessage.addListener((msg) => {
      if (msg.t === 'fields') {
        state.fields = msg.fields.map((field) => ({ key: fieldKey(frameId, field.id), frameId, field }));
        state.undoCount = msg.undoCount;
        state.blocked = msg.blockedFrames;
        this.handlers.onFields(this.fields, this.undoCount);
      } else if (msg.t === 'hover') {
        this.handlers.onHover(msg.id === null ? null : fieldKey(frameId, msg.id));
      } else {
        this.pending.get(`${frameId}:${msg.t}:${msg.requestId}`)?.(msg, frameId);
      }
    });
    port.onDisconnect.addListener(() => {
      if (this.frames.get(frameId) === state) {
        this.frames.delete(frameId);
        this.handlers.onFields(this.fields, this.undoCount);
      }
    });
    port.postMessage({ t: 'scan' });
  }

  private request(
    frameId: number,
    msg: ToFrame,
    requestId: string,
    replyType: 'fill-result' | 'undo-result',
  ): Promise<FromFrame | null> {
    const frame = this.frames.get(frameId);
    if (!frame) return Promise.resolve(null);
    const key = `${frameId}:${replyType}:${requestId}`;
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.pending.delete(key);
        resolve(null);
      }, REPLY_TIMEOUT_MS);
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
