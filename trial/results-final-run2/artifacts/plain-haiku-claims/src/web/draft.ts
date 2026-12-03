import { create } from 'zustand';

export type DraftState = {
  values: Record<string, string>;
  set: (name: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
};

/** A small store for one page's unsent input. Each page instance creates its own. */
export function createDraftStore() {
  return create<DraftState>()((set) => ({
    values: {},
    set: (name, value) => set((s) => ({ values: { ...s.values, [name]: value } })),
    reset: (values) => set({ values }),
  }));
}
