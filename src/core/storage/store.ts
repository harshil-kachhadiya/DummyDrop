import {
  DEFAULT_SETTINGS,
  normalizeHost,
  normalizeSettings,
  normalizeSites,
  SETTINGS_KEY,
  SITES_KEY,
  type SiteMemory,
  type Settings,
} from './schema';
import { FLOATING_POSITION_KEY, LEARNED_KEY } from './keys';
import { normalizeLearned, type Learned } from './learned';
import type { FieldChoice } from '../types';

/** Minimal key-value surface (chrome.storage.local in production, a Map in tests). */
export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  /** Fires for changes made anywhere (popup, options page, background). */
  subscribe(cb: (key: string, value: unknown) => void): () => void;
}

export function memoryKV(initial: Record<string, unknown> = {}): KV {
  const data = new Map(Object.entries(initial));
  const subs = new Set<(k: string, v: unknown) => void>();
  const emit = (k: string, v: unknown): void => subs.forEach((cb) => cb(k, v));
  return {
    get: (k) => Promise.resolve(data.has(k) ? JSON.parse(JSON.stringify(data.get(k))) : undefined),
    set: (k, v) => {
      data.set(k, JSON.parse(JSON.stringify(v)));
      emit(k, v);
      return Promise.resolve();
    },
    remove: (k) => {
      data.delete(k);
      emit(k, undefined);
      return Promise.resolve();
    },
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
}

/**
 * Serialises read-modify-write cycles so quick consecutive updates never clobber each other. The browser's lock covers
 * every page of the extension (popup, side panel, settings, background); without it only this page is covered.
 */
class Queue {
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private readonly key: string) {}
  run<T>(task: () => Promise<T>): Promise<T> {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (locks) return locks.request(this.key, task) as Promise<T>;
    const next = this.tail.then(task, task);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

export class SettingsStore {
  private readonly queue = new Queue(SETTINGS_KEY);
  constructor(private readonly kv: KV) {}

  async load(): Promise<Settings> {
    return normalizeSettings(await this.kv.get(SETTINGS_KEY));
  }

  /** Read the latest stored value, apply `mutate`, write back. Returns the new settings. */
  update(mutate: (draft: Settings) => void): Promise<Settings> {
    return this.queue.run(async () => {
      const draft = normalizeSettings(await this.kv.get(SETTINGS_KEY));
      mutate(draft);
      const next = normalizeSettings(draft);
      await this.kv.set(SETTINGS_KEY, next);
      return next;
    });
  }

  replace(settings: Settings): Promise<Settings> {
    return this.queue.run(async () => {
      const next = normalizeSettings(settings);
      await this.kv.set(SETTINGS_KEY, next);
      return next;
    });
  }

  reset(): Promise<Settings> {
    return this.queue.run(async () => {
      await this.kv.remove(SETTINGS_KEY);
      await this.kv.remove(SITES_KEY);
      await this.kv.remove(FLOATING_POSITION_KEY);
      await this.kv.remove(LEARNED_KEY);
      return normalizeSettings(DEFAULT_SETTINGS);
    });
  }

  subscribe(cb: (s: Settings) => void): () => void {
    return this.kv.subscribe((key, value) => {
      if (key === SETTINGS_KEY) cb(normalizeSettings(value));
    });
  }
}

export class SitesStore {
  private readonly queue = new Queue(SITES_KEY);
  constructor(private readonly kv: KV) {}

  async load(): Promise<SiteMemory> {
    return normalizeSites(await this.kv.get(SITES_KEY));
  }

  /** Remember (or, with null, forget) the type the user chose for a field on a site. */
  setChoice(host: string, fingerprint: string, type: FieldChoice | null): Promise<SiteMemory> {
    return this.queue.run(async () => {
      const mem = normalizeSites(await this.kv.get(SITES_KEY));
      const key = normalizeHost(host);
      const entry = { ...(mem[key] ?? {}) };
      if (type === null) delete entry[fingerprint];
      else entry[fingerprint] = type;
      if (Object.keys(entry).length === 0) delete mem[key];
      else mem[key] = entry;
      await this.kv.set(SITES_KEY, mem);
      return mem;
    });
  }

  /** Forget every choice of one type, on all sites (one of the user's own fields was deleted). */
  forgetType(type: FieldChoice): Promise<SiteMemory> {
    return this.queue.run(async () => {
      const mem = normalizeSites(await this.kv.get(SITES_KEY));
      for (const entry of Object.values(mem)) {
        for (const [fp, t] of Object.entries(entry)) if (t === type) delete entry[fp];
      }
      const next = normalizeSites(mem);
      await this.kv.set(SITES_KEY, next);
      return next;
    });
  }

  replace(memory: SiteMemory): Promise<SiteMemory> {
    return this.queue.run(async () => {
      const next = normalizeSites(memory);
      await this.kv.set(SITES_KEY, next);
      return next;
    });
  }

  subscribe(cb: (m: SiteMemory) => void): () => void {
    return this.kv.subscribe((key, value) => {
      if (key === SITES_KEY) cb(normalizeSites(value));
    });
  }
}

/** Field wording learned from the user's choices across sites. */
export class LearnedStore {
  private readonly queue = new Queue(LEARNED_KEY);
  constructor(private readonly kv: KV) {}

  async load(): Promise<Learned> {
    return normalizeLearned(await this.kv.get(LEARNED_KEY));
  }

  /** Read the latest memory, apply `change`, write it back. */
  update(change: (current: Learned) => Learned): Promise<Learned> {
    return this.queue.run(async () => {
      const next = normalizeLearned(change(normalizeLearned(await this.kv.get(LEARNED_KEY))));
      if (Object.keys(next).length === 0) await this.kv.remove(LEARNED_KEY);
      else await this.kv.set(LEARNED_KEY, next);
      return next;
    });
  }

  subscribe(cb: (l: Learned) => void): () => void {
    return this.kv.subscribe((key, value) => {
      if (key === LEARNED_KEY) cb(normalizeLearned(value));
    });
  }
}
