import { create } from "zustand";

/** Filter controls on the feedback list, before Apply is pressed. */
export interface FilterDraft {
  q: string;
  channel: string;
  areas: string[];
  topicId: string;
  status: string;
  sentiment: string;
  scoreMin: string;
  scoreMax: string;
  receivedMin: string;
  receivedMax: string;
}

export const emptyFilters: FilterDraft = {
  q: "",
  channel: "",
  areas: [],
  topicId: "",
  status: "",
  sentiment: "",
  scoreMin: "",
  scoreMax: "",
  receivedMin: "",
  receivedMax: "",
};

interface FilterStore {
  draft: FilterDraft;
  setDraft: (draft: FilterDraft) => void;
  update: (patch: Partial<FilterDraft>) => void;
}

export const useFeedbackFilterStore = create<FilterStore>()((set) => ({
  draft: emptyFilters,
  setDraft: (draft) => set({ draft }),
  update: (patch) => set((state) => ({ draft: { ...state.draft, ...patch } })),
}));

/** A feedback form left half done, kept per form (new, or edit of one row). */
export interface FeedbackFormValues {
  score: string;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string;
  receivedAt: string;
}

interface FormStore {
  key: string | null;
  values: FeedbackFormValues | null;
  open: (key: string, values: FeedbackFormValues) => void;
  update: (patch: Partial<FeedbackFormValues>) => void;
  clear: () => void;
}

export const useFeedbackFormStore = create<FormStore>()((set) => ({
  key: null,
  values: null,
  open: (key, values) => set({ key, values }),
  update: (patch) => set((state) => (state.values ? { values: { ...state.values, ...patch } } : {})),
  clear: () => set({ key: null, values: null }),
}));
