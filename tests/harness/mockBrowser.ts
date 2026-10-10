// Stand-in for `wxt/browser` so storage/imports resolve in the harness.
const store = new Map<string, unknown>();
export const browser = {
  storage: {
    local: {
      get: async (k: string) => ({ [k]: store.get(k) }),
      set: async (o: Record<string, unknown>) => void Object.entries(o).forEach(([k, v]) => store.set(k, v)),
      remove: async (k: string) => void store.delete(k),
    },
    onChanged: { addListener: () => undefined, removeListener: () => undefined },
  },
  tabs: { query: async () => [], connect: () => ({}) },
  scripting: { executeScript: async () => [] },
  runtime: { openOptionsPage: async () => undefined },
};
