import { create } from "zustand";

/** Filter drafts the user is typing, per list page. They reach the server only on Apply. */
interface DraftState {
  drafts: Record<string, Record<string, string>>;
  setDrafts: (path: string, values: Record<string, string>) => void;
  setDraft: (path: string, name: string, value: string) => void;
}

export const useDrafts = create<DraftState>()((set) => ({
  drafts: {},
  setDrafts: (path, values) => set((state) => ({ drafts: { ...state.drafts, [path]: values } })),
  setDraft: (path, name, value) =>
    set((state) => ({
      drafts: { ...state.drafts, [path]: { ...(state.drafts[path] ?? {}), [name]: value } },
    })),
}));
