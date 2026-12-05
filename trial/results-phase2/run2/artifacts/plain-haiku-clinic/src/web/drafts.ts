import { create } from "zustand";

// Filter drafts for one list page: what the form shows before Apply is pressed.
export interface DraftState {
  values: Record<string, string>;
  setValue: (key: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
}

export function createDraftStore() {
  return create<DraftState>()((set) => ({
    values: {},
    setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    replace: (values) => set({ values }),
  }));
}

export type DraftStore = ReturnType<typeof createDraftStore>;
