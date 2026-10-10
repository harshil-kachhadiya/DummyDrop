import { useCallback, useEffect, useState } from 'react';
import type { Settings, SettingsStore, SiteMemory, SitesStore } from '../core/storage';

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
  const update = useCallback((mutate: (draft: Settings) => void) => store.update(mutate), [store]);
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

/** Apply the chosen theme to <html>; "system" leaves the OS preference in charge. */
export function useTheme(theme: Settings['theme'] | undefined): void {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    if (theme === 'light' || theme === 'dark') root.classList.add(theme);
  }, [theme]);
}
