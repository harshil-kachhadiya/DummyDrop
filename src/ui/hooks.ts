import { useCallback, useEffect, useState } from 'react';
import {
  normalizeSettings,
  type Learned,
  type LearnedStore,
  type Settings,
  type SettingsStore,
  type SiteMemory,
  type SitesStore,
} from '../core/storage';

/** Settings kept in sync with storage: changes from the options page appear instantly. */
export function useSettings(store: SettingsStore) {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    let alive = true;
    void store.load().then((s) => alive && setSettings(s));
    const off = store.subscribe((s) => alive && setSettings(s));
    return () => {
      alive = false;
      off();
    };
  }, [store]);
  /**
   * Apply a change. The screen updates immediately (so a checkbox never looks unresponsive while
   * the storage write is in flight); the stored result then confirms or corrects it. Resolves to what was stored, or
   * to null when it could not be saved (the screen then goes back to what is stored).
   */
  const update = useCallback(
    (mutate: (draft: Settings) => void): Promise<Settings | null> => {
      setSettings((prev) => {
        if (!prev) return prev;
        const draft = structuredClone(prev);
        mutate(draft);
        return normalizeSettings(draft);
      });
      return store.update(mutate).catch(async () => {
        const stored = await store.load().catch(() => null);
        if (stored) setSettings(stored);
        return null;
      });
    },
    [store],
  );
  return { settings, update };
}

export function useSites(store: SitesStore) {
  const [memory, setMemory] = useState<SiteMemory>({});
  useEffect(() => {
    let alive = true;
    void store.load().then((m) => alive && setMemory(m));
    const off = store.subscribe((m) => alive && setMemory(m));
    return () => {
      alive = false;
      off();
    };
  }, [store]);
  return memory;
}

export function useLearned(store: LearnedStore) {
  const [learned, setLearned] = useState<Learned>({});
  useEffect(() => {
    let alive = true;
    void store.load().then((l) => alive && setLearned(l));
    const off = store.subscribe((l) => alive && setLearned(l));
    return () => {
      alive = false;
      off();
    };
  }, [store]);
  return learned;
}

/** Apply the chosen theme to <html>; "system" leaves the OS preference in charge. */
export function useTheme(theme: Settings['theme'] | undefined): void {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    if (theme === 'light' || theme === 'dark') root.classList.add(theme);
  }, [theme]);
}
