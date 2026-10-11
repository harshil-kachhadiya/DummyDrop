import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BAR_HEIGHT,
  clampPoint,
  defaultPoint,
  EDGE,
  isPoint,
  LAUNCHER_SIZE,
  nudge,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  panelSize,
  type Point,
} from '../../src/floating/geometry';
import { isFloatingCommand } from '../../src/floating/messages';
import { FloatingShell, type PositionStore } from '../../src/floating/shell';

describe('geometry', () => {
  const vp = { width: 1200, height: 800 };

  it('uses the full panel size when there is room and shrinks on small viewports', () => {
    expect(panelSize(vp)).toEqual({ width: PANEL_WIDTH, height: PANEL_HEIGHT + BAR_HEIGHT });
    expect(panelSize({ width: 360, height: 500 })).toEqual({ width: 344, height: 484 });
    expect(panelSize({ width: 100, height: 100 })).toEqual({ width: 280, height: 240 }); // never collapses to nothing
  });

  it('keeps a box inside the viewport with an edge margin', () => {
    const box = { width: 400, height: 592 };
    expect(clampPoint({ x: -50, y: -50 }, box, vp)).toEqual({ x: EDGE, y: EDGE });
    expect(clampPoint({ x: 5000, y: 5000 }, box, vp)).toEqual({ x: 1200 - 400 - EDGE, y: 800 - 592 - EDGE });
    expect(clampPoint({ x: 100.6, y: 40.2 }, box, vp)).toEqual({ x: 101, y: 40 });
    // A box bigger than the viewport pins to the margin instead of going negative.
    expect(clampPoint({ x: 30, y: 30 }, { width: 2000, height: 2000 }, vp)).toEqual({ x: EDGE, y: EDGE });
  });

  it('starts near the top-right corner, fully on screen', () => {
    const box = panelSize(vp);
    const p = defaultPoint(vp, box);
    expect(p.x + box.width).toBeLessThanOrEqual(vp.width - EDGE);
    expect(p.y).toBeGreaterThanOrEqual(EDGE);
    expect(p.x).toBeGreaterThan(vp.width / 2);
  });

  it('moves with arrow keys (Shift = bigger steps) and ignores other keys', () => {
    const p: Point = { x: 100, y: 100 };
    expect(nudge(p, 'ArrowRight', false)).toEqual({ x: 112, y: 100 });
    expect(nudge(p, 'ArrowLeft', true)).toEqual({ x: 52, y: 100 });
    expect(nudge(p, 'ArrowUp', false)).toEqual({ x: 100, y: 88 });
    expect(nudge(p, 'ArrowDown', true)).toEqual({ x: 100, y: 148 });
    expect(nudge(p, 'a', false)).toBeNull();
  });

  it('validates stored positions and commands', () => {
    expect(isPoint({ x: 1, y: 2 })).toBe(true);
    for (const bad of [null, undefined, 3, 'x', {}, { x: 1 }, { x: 'a', y: 2 }, { x: NaN, y: 1 }])
      expect(isPoint(bad)).toBe(false);
    expect(isFloatingCommand({ dd: 'floating', cmd: 'peek', on: true })).toBe(true);
    expect(isFloatingCommand({ dd: 'floating', cmd: 'close' })).toBe(true);
    for (const bad of [null, {}, { dd: 'floating', cmd: 'format-disk' }, { dd: 'other', cmd: 'peek' }, 'peek']) {
      expect(isFloatingCommand(bad)).toBe(false);
    }
  });
});

function memoryStore(initial: Point | null = null): PositionStore & { saved: Point[]; value: Point | null } {
  const s = {
    value: initial,
    saved: [] as Point[],
    load: () => Promise.resolve(s.value),
    save: (p: Point) => {
      s.value = p;
      s.saved.push(p);
    },
  };
  return s;
}

const ptr = (type: string, x: number, y: number, extra: MouseEventInit = {}): MouseEvent =>
  new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, ...extra });

describe('FloatingShell', () => {
  let shell: FloatingShell | null = null;
  const parts = () => {
    const host = document.querySelector('dummydrop-floating') as HTMLElement;
    const root = host.shadowRoot as ShadowRoot;
    return {
      host,
      launcher: root.querySelector('.launcher') as HTMLButtonElement,
      panel: root.querySelector('.panel') as HTMLElement,
      bar: root.querySelector('.bar') as HTMLElement,
      frame: root.querySelector('iframe') as HTMLIFrameElement | null,
    };
  };
  const make = async (store = memoryStore(), open = true, onClosed?: () => void) => {
    shell = new FloatingShell({
      doc: document,
      frameUrl: 'chrome-extension://abc/floating.html',
      store,
      shadowMode: 'open',
      ...(onClosed ? { onClosed } : {}),
    });
    await shell.mount(open);
    return { shell, store };
  };

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  });
  afterEach(() => {
    shell?.destroy();
    shell = null;
    document.body.innerHTML = '';
  });

  it('opens its window on mount, embedding the UI, with the icon hidden', async () => {
    await make();
    const { panel, launcher, frame, host } = parts();
    expect(panel.hidden).toBe(false);
    expect(launcher.hidden).toBe(true);
    expect(frame?.src).toBe('chrome-extension://abc/floating.html');
    expect(frame?.title).toBe('DummyDrop');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(shell?.isOpen).toBe(true);
    // Hardened against page CSS: every box property is pinned inline and !important.
    expect(host.style.cssText).toMatch(/all: initial/);
    expect(host.style.getPropertyPriority('z-index')).toBe('important');
    expect(host.style.getPropertyValue('z-index')).toBe('2147483647');
  });

  it('can start as just the icon, and never mounts twice', async () => {
    const { shell: s } = await make(memoryStore(), false);
    const { launcher, panel, frame } = parts();
    expect(launcher.hidden).toBe(false);
    expect(panel.hidden).toBe(true);
    expect(frame).toBeNull(); // the UI isn't loaded until it is first opened
    await s.mount(true);
    expect(document.querySelectorAll('dummydrop-floating')).toHaveLength(1);
  });

  it('puts the icon near the top-right by default and restores a saved position (kept on screen)', async () => {
    await make(memoryStore(), false);
    const first = parts().launcher;
    expect(parseInt(first.style.left)).toBeGreaterThan(600);
    shell?.destroy();
    await make(memoryStore({ x: 300, y: 200 }), false);
    expect([parts().launcher.style.left, parts().launcher.style.top]).toEqual(['300px', '200px']);
    shell?.destroy();
    await make(memoryStore({ x: 99999, y: -5 }), false);
    expect(parts().launcher.style.left).toBe(`${1200 - LAUNCHER_SIZE - EDGE}px`);
    expect(parts().launcher.style.top).toBe(`${EDGE}px`);
  });

  it('drags the icon, remembers where it was dropped, and does not treat the drop as a click', async () => {
    const { store } = await make(memoryStore({ x: 100, y: 100 }), false);
    const { launcher } = parts();
    launcher.dispatchEvent(ptr('pointerdown', 120, 120));
    launcher.dispatchEvent(ptr('pointermove', 220, 170));
    expect([launcher.style.left, launcher.style.top]).toEqual(['200px', '150px']);
    launcher.dispatchEvent(ptr('pointerup', 220, 170));
    launcher.dispatchEvent(new MouseEvent('click', { bubbles: true })); // the browser sends this after a drag
    expect(store.saved.at(-1)).toEqual({ x: 200, y: 150 });
    expect(shell?.isOpen).toBe(false);

    // A later, real click opens it.
    await new Promise((r) => setTimeout(r, 90));
    launcher.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shell?.isOpen).toBe(true);
  });

  it('treats a tiny movement as a click, not a drag', async () => {
    const { store } = await make(memoryStore({ x: 100, y: 100 }), false);
    const { launcher } = parts();
    launcher.dispatchEvent(ptr('pointerdown', 120, 120));
    launcher.dispatchEvent(ptr('pointermove', 122, 121));
    launcher.dispatchEvent(ptr('pointerup', 122, 121));
    launcher.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(store.saved).toHaveLength(0);
    expect(shell?.isOpen).toBe(true);
  });

  it('ignores non-primary buttons', async () => {
    const { store } = await make(memoryStore({ x: 100, y: 100 }), false);
    const { launcher } = parts();
    launcher.dispatchEvent(ptr('pointerdown', 120, 120, { button: 2 }));
    launcher.dispatchEvent(ptr('pointermove', 300, 300));
    launcher.dispatchEvent(ptr('pointerup', 300, 300));
    expect(store.saved).toHaveLength(0);
    expect(launcher.style.left).toBe('100px');
  });

  it('drags the window by its bar and can never be dragged off screen', async () => {
    const { store } = await make(memoryStore({ x: 400, y: 100 }));
    const { bar, panel } = parts();
    bar.dispatchEvent(ptr('pointerdown', 450, 110));
    bar.dispatchEvent(ptr('pointermove', 350, 160));
    expect([panel.style.left, panel.style.top]).toEqual(['300px', '150px']);
    expect(panel.classList.contains('dragging')).toBe(true); // lets the embedded page stop stealing the pointer
    bar.dispatchEvent(ptr('pointermove', -9000, -9000));
    expect([panel.style.left, panel.style.top]).toEqual([`${EDGE}px`, `${EDGE}px`]);
    bar.dispatchEvent(ptr('pointermove', 9000, 9000));
    expect(parseInt(panel.style.left) + parseInt(panel.style.width)).toBeLessThanOrEqual(1200 - EDGE);
    expect(parseInt(panel.style.top) + parseInt(panel.style.height)).toBeLessThanOrEqual(800 - EDGE);
    bar.dispatchEvent(ptr('pointerup', 9000, 9000));
    expect(panel.classList.contains('dragging')).toBe(false);
    expect(store.saved).toHaveLength(1);
  });

  it('moves with the keyboard (arrows, Shift for bigger steps) and persists', async () => {
    const { store } = await make(memoryStore({ x: 300, y: 100 }));
    const { bar, panel } = parts();
    bar.focus();
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    expect([panel.style.left, panel.style.top]).toEqual(['312px', '148px']);
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(store.saved.at(-1)).toEqual({ x: 312, y: 148 });
    expect(store.saved).toHaveLength(2);
  });

  it('collapses to the icon and expands again, keeping the loaded UI', async () => {
    await make();
    const frame = parts().frame;
    (parts().bar.querySelector('button[aria-label="Collapse to icon"]') as HTMLButtonElement).click();
    expect(parts().panel.hidden).toBe(true);
    expect(parts().launcher.hidden).toBe(false);
    shell?.toggle();
    expect(shell?.isOpen).toBe(true);
    expect(parts().frame).toBe(frame); // not reloaded: scan state and selection survive
    shell?.toggle();
    expect(shell?.isOpen).toBe(false);
  });

  it('fades only while open, and a collapse clears the fade', async () => {
    await make();
    shell?.peek(true);
    expect(parts().panel.dataset.peek).toBe('true');
    shell?.peek(false);
    expect(parts().panel.dataset.peek).toBeUndefined();
    shell?.peek(true);
    shell?.collapse();
    expect(parts().panel.dataset.peek).toBeUndefined();
    shell?.peek(true); // collapsed: nothing to fade
    expect(parts().panel.dataset.peek).toBeUndefined();
  });

  it('closes completely from the bar, once, and tells the owner', async () => {
    const onClosed = vi.fn();
    await make(memoryStore(), true, onClosed);
    (parts().bar.querySelector('button[aria-label="Close DummyDrop"]') as HTMLButtonElement).click();
    expect(document.querySelector('dummydrop-floating')).toBeNull();
    expect(onClosed).toHaveBeenCalledTimes(1);
    shell?.destroy(); // harmless when already gone
    expect(shell?.isMounted).toBe(false);
  });

  it('keeps itself on screen when the window is resized', async () => {
    await make(memoryStore({ x: 700, y: 150 }), false);
    Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
    window.dispatchEvent(new Event('resize'));
    expect(parseInt(parts().launcher.style.left)).toBeLessThanOrEqual(500 - LAUNCHER_SIZE - EDGE);
  });

  it('survives a storage failure when loading its position', async () => {
    const store: PositionStore = { load: () => Promise.reject(new Error('storage gone')), save: () => undefined };
    await make(store as never, false);
    expect(parts().launcher.hidden).toBe(false);
  });
});
