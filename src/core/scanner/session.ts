import { FillEngine } from '../fill/engine';
import type { FromFrame, ToFrame } from '../messaging/protocol';
import { PORT_NAME } from '../messaging/protocol';
import { Highlighter } from './highlight';
import { FieldScanner } from './scanner';

/** The subset of chrome.runtime.Port the session uses (eases testing). */
export interface PortLike {
  name: string;
  postMessage(msg: FromFrame): void;
  onMessage: { addListener(cb: (msg: ToFrame) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

export interface ConnectSource {
  onConnect: { addListener(cb: (port: PortLike) => void): void; removeListener(cb: (port: PortLike) => void): void };
}

/**
 * One scanner per frame. Talks to the popup over a port: the port's lifetime
 * is the popup's lifetime, so highlights and hover listeners are always
 * cleaned up when the popup closes.
 */
export class FrameSession {
  readonly scanner: FieldScanner;
  private readonly highlighter: Highlighter;
  private readonly engine: FillEngine;
  private ports = new Set<PortLike>();
  /** Shared by every one-field fill on this page load, so those fields agree with each other. */
  private readonly pageSeed = crypto.getRandomValues(new Uint32Array(1))[0] as number;
  private hoverId: string | null = null;
  private hoverRaf = 0;
  private readonly connectHandler = (port: PortLike): void => this.accept(port);
  private readonly onOver = (e: MouseEvent): void => this.handleOver(e);
  private readonly onOut = (e: MouseEvent): void => this.handleOut(e);

  constructor(
    private readonly doc: Document,
    private readonly source: ConnectSource,
    opts: { checkLayout?: boolean; debounceMs?: number } = {},
  ) {
    this.scanner = new FieldScanner(doc, opts);
    this.highlighter = new Highlighter(doc);
    this.engine = new FillEngine(this.scanner);
    source.onConnect.addListener(this.connectHandler);
  }

  destroy(): void {
    this.source.onConnect.removeListener(this.connectHandler);
    this.detachHover();
    this.highlighter.destroy();
    this.scanner.destroy();
    this.ports.clear();
  }

  private accept(port: PortLike): void {
    if (port.name !== PORT_NAME) return;
    this.ports.add(port);
    if (this.ports.size === 1) this.attachHover();
    const stopWatching = this.scanner.onChange(() => this.sendFields());

    port.onMessage.addListener((msg) => {
      if (msg.t === 'scan') {
        port.postMessage(this.fieldsMessage());
        this.watchHost();
      } else if (msg.t === 'highlight') {
        this.highlight(msg.id);
      } else if (msg.t === 'fill') {
        // Don't leave the outline sitting on top of what was just filled.
        this.highlighter.hide();
        const results = this.engine.fill(msg.request);
        port.postMessage({ t: 'fill-result', requestId: msg.request.requestId, results });
        port.postMessage(this.fieldsMessage());
      } else if (msg.t === 'undo') {
        const restored = this.engine.undoLast();
        port.postMessage({ t: 'undo-result', requestId: msg.requestId, restored });
        port.postMessage(this.fieldsMessage());
      } else if (msg.t === 'focused') {
        const id = this.scanner.focusedId();
        port.postMessage({ t: 'focused-result', requestId: msg.requestId, id, seed: this.pageSeed });
      } else if (msg.t === 'captureValues') {
        port.postMessage({ t: 'captured', requestId: msg.requestId, ...this.captureValues() });
      }
    });
    port.onDisconnect.addListener(() => {
      this.ports.delete(port);
      stopWatching();
      if (this.ports.size === 0) {
        this.detachHover();
        this.highlighter.hide();
      }
    });
  }

  /**
   * This frame's fields and their current values, keyed by fingerprint. Empty fields are left out, and sensitive
   * ones (passwords, cards, one-time codes, sign-in fields) are never read: they are only counted in `skipped`.
   */
  private captureValues(): { values: Record<string, string>; skipped: number } {
    const values: Record<string, string> = {};
    let skipped = 0;
    for (const field of this.scanner.scan()) {
      if (this.scanner.isSensitive(field.id)) {
        if (field.hasValue) skipped += 1;
        continue;
      }
      const value = this.scanner.readValue(field.id);
      if (value !== null && value !== '') values[field.fingerprint] = value;
    }
    return { values, skipped };
  }

  private fieldsMessage(): FromFrame {
    return {
      t: 'fields',
      fields: this.scanner.scan(),
      undoCount: this.engine.undoCount,
      blockedFrames: this.scanner.blockedFrames(),
    };
  }

  private sendFields(): void {
    this.send(this.fieldsMessage());
  }

  private watchHost(): void {
    const host = this.highlighter.getHost();
    if (host) this.scanner.ignore(host);
  }

  private send(msg: FromFrame): void {
    for (const p of this.ports) {
      try {
        p.postMessage(msg);
      } catch {
        this.ports.delete(p);
      }
    }
  }

  private highlight(id: string | null): void {
    if (id === null) {
      this.highlighter.hide();
      return;
    }
    const els = this.scanner.elementsFor(id);
    this.highlighter.show(els, true);
    this.watchHost();
  }

  // ---- page -> popup hover ----

  private attachHover(): void {
    this.doc.addEventListener('mouseover', this.onOver, true);
    this.doc.addEventListener('mouseout', this.onOut, true);
  }

  private detachHover(): void {
    this.doc.removeEventListener('mouseover', this.onOver, true);
    this.doc.removeEventListener('mouseout', this.onOut, true);
  }

  private handleOver(e: MouseEvent): void {
    const origin = (e.composedPath?.()[0] ?? e.target) as Element | null;
    const id = this.scanner.idForElement(origin);
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.emitHover();
  }

  private handleOut(e: MouseEvent): void {
    if (e.relatedTarget) return;
    this.hoverId = null;
    this.emitHover();
  }

  private emitHover(): void {
    const win = this.doc.defaultView;
    if (!win) return;
    if (this.hoverRaf) win.cancelAnimationFrame(this.hoverRaf);
    this.hoverRaf = win.requestAnimationFrame(() => {
      this.hoverRaf = 0;
      this.send({ t: 'hover', id: this.hoverId });
    });
  }
}
