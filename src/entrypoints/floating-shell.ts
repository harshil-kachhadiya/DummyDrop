import { FloatingShell, HOST_TAG } from '../floating/shell';
import { resolveLanguage, setLanguage, t } from '../i18n';
import { isPoint } from '../floating/geometry';
import { FLOATING_POSITION_KEY, isFloatingCommand } from '../floating/messages';

declare const __DD_E2E__: boolean;

interface Installed {
  toggle(): void;
  destroy(): void;
  isAlive(): boolean;
  /** The page has removed the window from the document. */
  isGone(): boolean;
}
const KEY = '__ddFloating__';

function runtimeAlive(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

// Unlisted script, injected on demand (activeTab or an always-on site): shows the draggable icon and
// the floating window. Injecting again toggles it, so the shortcut behaves like a switch.
export default defineUnlistedScript(() => {
  const g = globalThis as unknown as Record<string, Installed | undefined>;
  const existing = g[KEY];
  if (existing) {
    if (existing.isAlive() && !existing.isGone()) {
      existing.toggle();
      return;
    }
    try {
      existing.destroy();
    } catch {
      /* orphaned by an extension reload */
    }
  }

  const shell = new FloatingShell({
    doc: document,
    shadowMode: __DD_E2E__ ? 'open' : 'closed',
    frameUrl: chrome.runtime.getURL('/floating.html' as never),
    translate: t,
    prepare: async () => {
      const saved = (await chrome.storage.local.get('dd:settings'))['dd:settings'] as { language?: string } | undefined;
      setLanguage(resolveLanguage(saved?.language === 'en' || saved?.language === 'hi' ? saved.language : 'auto'));
    },
    store: {
      load: async () => {
        const v = (await chrome.storage.local.get(FLOATING_POSITION_KEY))[FLOATING_POSITION_KEY];
        return isPoint(v) ? v : null;
      },
      save: (p) => void chrome.storage.local.set({ [FLOATING_POSITION_KEY]: p }),
    },
    onClosed: () => {
      chrome.runtime.onMessage.removeListener(onMessage);
      delete g[KEY];
    },
  });

  // Commands come only from the extension's own pages (never from the web page).
  const onMessage = (msg: unknown): void => {
    if (!isFloatingCommand(msg)) return;
    if (msg.cmd === 'peek') shell.peek(msg.on === true);
    else if (msg.cmd === 'close') shell.destroy();
    else if (msg.cmd === 'collapse') shell.collapse();
    else if (msg.cmd === 'toggle') shell.toggle();
  };
  chrome.runtime.onMessage.addListener(onMessage);

  g[KEY] = {
    toggle: () => shell.toggle(),
    destroy: () => shell.destroy(),
    isAlive: runtimeAlive,
    isGone: () => shell.isGone,
  };
  // A window left behind by an earlier version of the extension (updated while the page was open) is dead.
  document.querySelectorAll(HOST_TAG).forEach((el) => el.remove());
  void shell.mount(true);
});
