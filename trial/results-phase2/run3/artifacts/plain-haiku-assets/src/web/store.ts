import { create } from "zustand";

// UI-only state for a list page: the filter values the user is typing, before Apply.
interface DraftState {
  values: Record<string, string>;
  set: (key: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
}

function makeStore() {
  return create<DraftState>()((set) => ({
    values: {},
    set: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    replace: (values) => set({ values }),
  }));
}

// One small store per resource's list page.
const stores = new Map<string, ReturnType<typeof makeStore>>();

export function draftStore(path: string): ReturnType<typeof makeStore> {
  let store = stores.get(path);
  if (!store) {
    store = makeStore();
    stores.set(path, store);
  }
  return store;
}
