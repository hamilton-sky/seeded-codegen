import { create } from "zustand";

/** The filter form's drafts on the work orders list: typed here, applied to the URL on Apply. */
export interface FilterDraft {
  q: string;
  status: string;
  priority: string;
  locationId: string;
  assigneeId: string;
  dueMin: string;
  dueMax: string;
}

export const emptyDraft: FilterDraft = {
  q: "",
  status: "",
  priority: "",
  locationId: "",
  assigneeId: "",
  dueMin: "",
  dueMax: "",
};

interface WorkOrderListStore {
  draft: FilterDraft;
  setDraft: (changes: Partial<FilterDraft>) => void;
  replaceDraft: (draft: FilterDraft) => void;
}

export const useWorkOrderListStore = create<WorkOrderListStore>((set) => ({
  draft: emptyDraft,
  setDraft: (changes) => set((state) => ({ draft: { ...state.draft, ...changes } })),
  replaceDraft: (draft) => set({ draft }),
}));
