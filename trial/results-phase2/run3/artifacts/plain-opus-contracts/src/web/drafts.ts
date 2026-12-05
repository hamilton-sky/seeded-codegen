import { create } from "zustand";

type DraftState<V> = {
  drafts: Record<string, V>;
  setDraft: (key: string, values: V) => void;
  clearDraft: (key: string) => void;
};

/** A small store of half-done forms, keyed by `new` or the row's id, so leaving a form keeps what was typed. */
export function createDraftStore<V>() {
  return create<DraftState<V>>((set) => ({
    drafts: {},
    setDraft: (key, values) => set((s) => ({ drafts: { ...s.drafts, [key]: values } })),
    clearDraft: (key) =>
      set((s) => {
        const drafts = { ...s.drafts };
        delete drafts[key];
        return { drafts };
      }),
  }));
}
