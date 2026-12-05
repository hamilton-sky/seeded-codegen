import { create } from "zustand";

// Filter and search values the user has typed on each list page, kept until they are applied or cleared.
export interface ListDraftState {
  drafts: Record<string, Record<string, string>>;
  setDraft: (path: string, values: Record<string, string>) => void;
}

export const useListDrafts = create<ListDraftState>()((set) => ({
  drafts: {},
  setDraft: (path, values) => set((state) => ({ drafts: { ...state.drafts, [path]: values } })),
}));
