import {
  BAR_HEIGHT,
  clampPoint,
  defaultPoint,
  DRAG_THRESHOLD,
  LAUNCHER_SIZE,
  nudge,
  panelSize,
  type Point,
  type Size,
} from './geometry';

export interface PositionStore {
  load(): Promise<Point | null>;
  save(p: Point): void;
}

export interface ShellOptions {
  doc: Document;
  /** URL of the embedded UI (the extension's floating page). */
  frameUrl: string;
  store: PositionStore;
  /** Translate the shell's own few labels (default: English as written). */
  translate?: (text: string) => string;
  /** Runs before anything is drawn, e.g. to load the saved language. */
  prepare?: () => Promise<void>;
  /** Tests use `open` so they can look inside; real pages get `closed`. */
  shadowMode?: 'open' | 'closed';
  /** Called once the user closes the window completely. */
  onClosed?: () => void;
}

const HOST_TAG = 'dummydrop-floating';

const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  button { font: inherit; color: inherit; }
  .launcher {
    position: fixed; width: ${LAUNCHER_SIZE}px; height: ${LAUNCHER_SIZE}px; padding: 0; border: 0; border-radius: 14px;
    cursor: grab; touch-action: none; background: transparent;
    box-shadow: 0 8px 24px rgba(20,22,40,.35), 0 1px 3px rgba(20,22,40,.3);
    transition: transform 120ms ease, box-shadow 120ms ease;
  }
  .launcher:hover { transform: scale(1.06); }
  .launcher:active, .launcher.dragging { cursor: grabbing; transform: scale(1.02); }
  .launcher svg { display: block; width: 100%; height: 100%; border-radius: 14px; pointer-events: none; }
  .launcher:focus-visible, .bar:focus-visible, .bar button:focus-visible { outline: 2px solid #7b7bef; outline-offset: 2px; }
  .panel {
    position: fixed; display: flex; flex-direction: column; overflow: hidden; border-radius: 14px;
    background: #fff; border: 1px solid rgba(120,124,150,.35);
    box-shadow: 0 18px 48px rgba(20,22,40,.38), 0 2px 8px rgba(20,22,40,.25);
    transition: opacity 120ms ease;
  }
  .panel[hidden], .launcher[hidden] { display: none; }
  .panel[data-peek="true"] { opacity: .3; }
  .bar {
    flex: none; height: ${BAR_HEIGHT}px; display: flex; align-items: center; gap: 6px; padding: 0 6px 0 12px;
    background: #f1f2f7; color: #3b4054; font: 600 12px/1 system-ui, 'Segoe UI', sans-serif; cursor: grab;
    touch-action: none; user-select: none; border-bottom: 1px solid rgba(120,124,150,.3);
  }
  .bar.dragging { cursor: grabbing; }
  .grip { width: 14px; height: 14px; opacity: .55; flex: none; }
  .title { flex: 1; }
  .bar button {
    width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: transparent; cursor: pointer;
    display: grid; place-items: center; font-size: 16px; line-height: 1;
  }
  .bar button:hover { background: rgba(120,124,150,.22); }
  iframe { flex: 1; width: 100%; border: 0; display: block; background: #fff; }
  .panel.dragging iframe { pointer-events: none; }
  @media (prefers-color-scheme: dark) {
    .panel { background: #14151a; border-color: rgba(160,166,200,.28); }
    .bar { background: #1f2029; color: #d4d7e4; border-bottom-color: rgba(160,166,200,.22); }
    iframe { background: #14151a; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;

const LOGO = `<svg viewBox="0 0 128 128" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7676EB"/><stop offset="1" stop-color="#4A4AC4"/></linearGradient>
  </defs>
  <rect width="128" height="128" rx="30" fill="url(#bg)"/>
  <rect x="26" y="90" width="76" height="12" rx="6" fill="#fff" fill-opacity=".28"/>
  <path d="M64 16c17 20 28 34 28 49a28 28 0 0 1-56 0c0-15 11-29 28-49Z" fill="#fff"/>
</svg>`;

const GRIP = `<svg class="grip" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="currentColor">
  <circle cx="5" cy="3" r="1.4"/><circle cx="11" cy="3" r="1.4"/><circle cx="5" cy="8" r="1.4"/><circle cx="11" cy="8" r="1.4"/><circle cx="5" cy="13" r="1.4"/><circle cx="11" cy="13" r="1.4"/>
</svg>`;

/**
 * A draggable launcher icon plus a floating window that embeds the extension UI. Everything lives in
 * a Shadow DOM so the page's CSS cannot restyle it, in the browser's top layer so no page `z-index`
 * can cover it, and its position is kept on screen and remembered.
 */
export class FloatingShell {
  private readonly doc: Document;
  private host: HTMLElement | null = null;
  private launcher!: HTMLButtonElement;
  private panel!: HTMLElement;
  private bar!: HTMLElement;
  private frame: HTMLIFrameElement | null = null;
  private point: Point | null = null;
  private opened = false;
  private readonly onResize = (): void => this.layout();

  constructor(private readonly opts: ShellOptions) {
    this.doc = opts.doc;
  }

  get isOpen(): boolean {
    return this.opened;
  }
  get isMounted(): boolean {
    return this.host?.isConnected === true;
  }
  /** The embedded UI's window (once opened), e.g. to message it. */
  get frameWindow(): Window | null {
    return this.frame?.contentWindow ?? null;
  }

  async mount(openNow = true): Promise<void> {
    if (this.host) return;
    await this.opts.prepare?.().catch(() => undefined);
    const tr = this.opts.translate ?? ((x: string): string => x);
    const saved = await this.opts.store.load().catch(() => null);
    const host = this.doc.createElement(HOST_TAG);
    // Page CSS can still reach this one element, so pin every property that matters.
    host.style.cssText =
      'all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; width: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; background: transparent !important; display: block !important; z-index: 2147483647 !important;';
    const root = host.attachShadow({ mode: this.opts.shadowMode ?? 'closed' });
    const style = this.doc.createElement('style');
    style.textContent = CSS;

    this.launcher = this.doc.createElement('button');
    this.launcher.type = 'button';
    this.launcher.className = 'launcher';
    this.launcher.setAttribute('aria-label', tr('Open DummyDrop'));
    this.launcher.title = tr('DummyDrop. Click to open, drag to move');
    this.launcher.innerHTML = LOGO;

    this.panel = this.doc.createElement('div');
    this.panel.className = 'panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'DummyDrop');
    this.panel.hidden = true;
    this.bar = this.doc.createElement('div');
    this.bar.className = 'bar';
    this.bar.tabIndex = 0;
    this.bar.setAttribute('role', 'group');
    this.bar.setAttribute(
      'aria-label',
      tr('Move DummyDrop. Drag, or use the arrow keys (hold Shift for bigger steps)'),
    );
    this.bar.innerHTML = `${GRIP}<span class="title">DummyDrop</span>`;
    const collapse = this.button(tr('Collapse to icon'), '–', () => this.collapse());
    const close = this.button(tr('Close DummyDrop'), '×', () => this.destroy());
    this.bar.append(collapse, close);
    this.panel.append(this.bar);

    root.append(style, this.launcher, this.panel);
    this.doc.documentElement.appendChild(host);
    this.host = host;
    try {
      // Top layer: above any page stacking context.
      host.popover = 'manual';
      host.showPopover();
    } catch {
      /* older browsers: the max z-index above still applies */
    }

    this.point = saved ?? null;
    this.wireDrag(this.launcher, 'launcher');
    this.wireDrag(this.bar, 'bar');
    this.bar.addEventListener('keydown', (e) => this.onBarKey(e));
    this.launcher.addEventListener('click', (e) => {
      if (this.suppressClick) {
        e.preventDefault();
        this.suppressClick = false;
        return;
      }
      this.expand();
    });
    this.doc.defaultView?.addEventListener('resize', this.onResize);
    this.layout();
    if (openNow) this.expand();
  }

  expand(): void {
    if (!this.host) return;
    this.ensureFrame();
    this.opened = true;
    this.panel.hidden = false;
    this.launcher.hidden = true;
    this.layout();
  }

  collapse(): void {
    if (!this.host) return;
    this.opened = false;
    this.panel.hidden = true;
    this.panel.removeAttribute('data-peek');
    this.launcher.hidden = false;
    this.layout();
    this.launcher.focus({ preventScroll: true });
  }

  toggle(): void {
    if (this.opened) this.collapse();
    else this.expand();
  }

  /** Fade the window so the page behind it shows through (the embedded UI asks for this on hover). */
  peek(on: boolean): void {
    if (!this.host) return;
    if (on && this.opened) this.panel.setAttribute('data-peek', 'true');
    else this.panel.removeAttribute('data-peek');
  }

  destroy(): void {
    this.doc.defaultView?.removeEventListener('resize', this.onResize);
    this.host?.remove();
    this.host = null;
    this.frame = null;
    this.opened = false;
    this.opts.onClosed?.();
  }

  // ---- internals ----

  private button(label: string, glyph: string, onClick: () => void): HTMLButtonElement {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.textContent = glyph;
    b.addEventListener('click', onClick);
    // Pressing a bar button must not start a drag.
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    return b;
  }

  private ensureFrame(): void {
    if (this.frame) return;
    const frame = this.doc.createElement('iframe');
    frame.title = 'DummyDrop';
    frame.src = this.opts.frameUrl;
    this.frame = frame;
    this.panel.append(frame);
  }

  private viewport(): Size {
    const w = this.doc.defaultView;
    return { width: w?.innerWidth ?? 1024, height: w?.innerHeight ?? 768 };
  }

  private box(): Size {
    return this.opened ? panelSize(this.viewport()) : { width: LAUNCHER_SIZE, height: LAUNCHER_SIZE };
  }

  /** Apply the current point (clamped for the current box) to the launcher and panel. */
  private layout(): void {
    if (!this.host) return;
    const vp = this.viewport();
    const size = this.box();
    const wanted = this.point ?? defaultPoint(vp, panelSize(vp));
    const p = clampPoint(wanted, size, vp);
    this.point = p;
    if (this.opened) {
      this.panel.style.left = `${p.x}px`;
      this.panel.style.top = `${p.y}px`;
      this.panel.style.width = `${size.width}px`;
      this.panel.style.height = `${size.height}px`;
    } else {
      this.launcher.style.left = `${p.x}px`;
      this.launcher.style.top = `${p.y}px`;
    }
  }

  private persist(): void {
    if (this.point) this.opts.store.save(this.point);
  }

  private suppressClick = false;

  private wireDrag(handle: HTMLElement, kind: 'launcher' | 'bar'): void {
    let start: { px: number; py: number; origin: Point } | null = null;
    let moved = false;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      start = { px: e.clientX, py: e.clientY, origin: { ...(this.point ?? { x: 0, y: 0 }) } };
      moved = false;
      handle.setPointerCapture?.(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.px;
      const dy = e.clientY - start.py;
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!moved) {
        moved = true;
        handle.classList.add('dragging');
        if (kind === 'bar') this.panel.classList.add('dragging');
      }
      this.point = { x: start.origin.x + dx, y: start.origin.y + dy };
      this.layout();
    });
    const end = (e: PointerEvent): void => {
      if (!start) return;
      handle.releasePointerCapture?.(e.pointerId);
      handle.classList.remove('dragging');
      this.panel.classList.remove('dragging');
      if (moved) {
        this.persist();
        // A drag that ends on the icon must not also count as a click.
        if (kind === 'launcher') {
          this.suppressClick = true;
          // The click (if any) follows immediately; don't swallow a later, real one.
          setTimeout(() => (this.suppressClick = false), 60);
        }
      }
      start = null;
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  private onBarKey(e: KeyboardEvent): void {
    if (e.target !== this.bar) return;
    const next = nudge(this.point ?? { x: 0, y: 0 }, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    this.point = next;
    this.layout();
    this.persist();
  }
}
