import { create } from "zustand";

/** Filter and search values as the user is typing them, before Apply sends them to the URL. */
export function createDraftStore() {
  return create<{
    values: Record<string, string>;
    setValue: (key: string, value: string) => void;
    replace: (values: Record<string, string>) => void;
  }>()((set) => ({
    values: {},
    setValue: (key, value) => set((state) => ({ values: { ...state.values, [key]: value } })),
    replace: (values) => set({ values }),
  }));
}
