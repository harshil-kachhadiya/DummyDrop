/** Pure layout maths for the floating window (kept free of the DOM so it can be tested directly). */

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}

export const PANEL_WIDTH = 400;
export const PANEL_HEIGHT = 560;
/** Height of the drag bar above the embedded UI. */
export const BAR_HEIGHT = 32;
export const LAUNCHER_SIZE = 48;
/** Breathing room kept between the window and the edge of the page. */
export const EDGE = 8;
/** Pointer travel (px) before a press on the icon counts as a drag rather than a click. */
export const DRAG_THRESHOLD = 4;

/** The panel shrinks on small viewports instead of overflowing them. */
export function panelSize(viewport: Size): Size {
  return {
    width: Math.max(280, Math.min(PANEL_WIDTH, viewport.width - EDGE * 2)),
    height: Math.max(240, Math.min(PANEL_HEIGHT + BAR_HEIGHT, viewport.height - EDGE * 2)),
  };
}

/** Keep a box of `size` fully inside the viewport (with a small margin). */
export function clampPoint(p: Point, size: Size, viewport: Size): Point {
  const maxX = Math.max(EDGE, viewport.width - size.width - EDGE);
  const maxY = Math.max(EDGE, viewport.height - size.height - EDGE);
  return {
    x: Math.round(Math.min(Math.max(p.x, EDGE), maxX)),
    y: Math.round(Math.min(Math.max(p.y, EDGE), maxY)),
  };
}

/** First appearance: the top-right corner, where it rarely sits on top of a form. */
export function defaultPoint(viewport: Size, size: Size): Point {
  return clampPoint({ x: viewport.width - size.width - 24, y: 72 }, size, viewport);
}

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Keyboard dragging: arrows move by 12px, Shift+arrows by 48px. Returns null for other keys. */
export function nudge(p: Point, key: string, shift: boolean): Point | null {
  const d = ARROWS[key];
  if (!d) return null;
  const step = shift ? 48 : 12;
  return { x: p.x + d.x * step, y: p.y + d.y * step };
}

/** Is the stored value a usable point? (Storage can hold anything.) */
export function isPoint(v: unknown): v is Point {
  return typeof v === 'object' && v !== null && Number.isFinite((v as Point).x) && Number.isFinite((v as Point).y);
}
