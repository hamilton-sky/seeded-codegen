import { create } from "zustand";

import { EMPTY_FILTERS, type FilterDraft } from "./lib/feedbackFilters";

/** UI state of the feedback list: the filter form as the team is editing it. */
interface FilterStore {
  draft: FilterDraft;
  setDraft: (draft: FilterDraft) => void;
  patch: (change: Partial<FilterDraft>) => void;
}

export const useFeedbackFilterStore = create<FilterStore>()((set) => ({
  draft: EMPTY_FILTERS,
  setDraft: (draft) => set({ draft }),
  patch: (change) => set((state) => ({ draft: { ...state.draft, ...change } })),
}));

/** UI state of one feedback's detail page. */
interface DetailStore {
  topicToAdd: string;
  deleteOpen: boolean;
  setTopicToAdd: (topicId: string) => void;
  setDeleteOpen: (open: boolean) => void;
}

export const useFeedbackDetailStore = create<DetailStore>()((set) => ({
  topicToAdd: "",
  deleteOpen: false,
  setTopicToAdd: (topicToAdd) => set({ topicToAdd }),
  setDeleteOpen: (deleteOpen) => set({ deleteOpen }),
}));
