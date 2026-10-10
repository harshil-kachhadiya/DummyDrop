const HOST_TAG = 'dummydrop-highlight';

const STYLE = `
  :host { all: initial; }
  .box {
    position: fixed;
    box-sizing: border-box;
    pointer-events: none;
    border: 2px solid #5b5bd6;
    border-radius: 6px;
    background: rgba(91, 91, 214, 0.10);
    box-shadow: 0 0 0 4px rgba(91, 91, 214, 0.22);
    transition: left 120ms ease, top 120ms ease, width 120ms ease, height 120ms ease, opacity 120ms ease;
    opacity: 0;
  }
  .box.on { opacity: 1; }
  @media (prefers-reduced-motion: reduce) { .box { transition: none; } }
`;

/**
 * Outline overlay rendered inside a closed Shadow DOM, so page CSS can neither
 * break it nor leak into it.
 */
export class Highlighter {
  private host: HTMLElement | null = null;
  private box: HTMLElement | null = null;
  private target: HTMLElement[] = [];
  private raf = 0;
  private readonly onMove = (): void => this.queueUpdate();

  constructor(private readonly doc: Document) {}

  /** The host element, once created (so the scanner can ignore its mutations). */
  getHost(): HTMLElement | null {
    return this.host;
  }

  show(elements: HTMLElement[], scroll = true): void {
    const first = elements[0];
    if (!first) {
      this.hide();
      return;
    }
    this.ensure();
    this.target = elements;
    if (scroll) {
      const reduce = this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      first.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
    this.update();
    const win = this.doc.defaultView;
    win?.addEventListener('scroll', this.onMove, true);
    win?.addEventListener('resize', this.onMove);
  }

  hide(): void {
    this.target = [];
    this.box?.classList.remove('on');
    const win = this.doc.defaultView;
    win?.removeEventListener('scroll', this.onMove, true);
    win?.removeEventListener('resize', this.onMove);
    if (this.raf) win?.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  destroy(): void {
    this.hide();
    this.host?.remove();
    this.host = null;
    this.box = null;
  }

  private ensure(): void {
    if (this.host?.isConnected) return;
    const host = this.doc.createElement(HOST_TAG);
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText =
      'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; display: block;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = this.doc.createElement('style');
    style.textContent = STYLE;
    const box = this.doc.createElement('div');
    box.className = 'box';
    shadow.append(style, box);
    (this.doc.documentElement).appendChild(host);
    this.host = host;
    this.box = box;
  }

  private queueUpdate(): void {
    if (this.raf) return;
    const win = this.doc.defaultView;
    if (!win) return;
    this.raf = win.requestAnimationFrame(() => {
      this.raf = 0;
      this.update();
    });
  }

  private update(): void {
    if (!this.box || this.target.length === 0) return;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const el of this.target) {
      const r = el.getBoundingClientRect();
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
    const pad = 3;
    const s = this.box.style;
    s.left = `${left - pad}px`;
    s.top = `${top - pad}px`;
    s.width = `${right - left + pad * 2}px`;
    s.height = `${bottom - top + pad * 2}px`;
    this.box.classList.add('on');
  }
}
