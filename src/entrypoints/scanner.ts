import { FrameSession, type ConnectSource } from '../core/scanner';

interface Installed {
  destroy(): void;
  isAlive(): boolean;
}

const KEY = '__dummydrop__';

function runtimeAlive(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

// Unlisted script: injected on demand via chrome.scripting.executeScript
// (activeTab), never declared in the manifest, so the extension holds no
// host permissions. Injecting again into a frame that already has a live
// instance is a no-op (the popup re-injects to catch frames added later);
// an instance orphaned by an extension reload is replaced.
export default defineUnlistedScript(() => {
  // Never scan the extension's own pages (the floating window is one, embedded in the host page).
  if (location.protocol === 'chrome-extension:') return;
  const g = globalThis as unknown as Record<string, Installed | undefined>;
  const existing = g[KEY];
  if (existing) {
    if (existing.isAlive()) return;
    try {
      existing.destroy();
    } catch {
      /* orphaned context */
    }
  }
  // An outline left behind by an earlier version of the extension would never go away.
  document.querySelectorAll('dummydrop-highlight').forEach((el) => el.remove());
  const session = new FrameSession(document, chrome.runtime as unknown as ConnectSource);
  g[KEY] = { destroy: () => session.destroy(), isAlive: runtimeAlive };
});
