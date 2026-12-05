import { create } from "zustand";

/* Filter drafts on the feedback list: what is typed, before Apply. */
export interface FeedbackDraft {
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

export const EMPTY_DRAFT: FeedbackDraft = {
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

interface DraftStore {
  draft: FeedbackDraft;
  setField: <K extends keyof FeedbackDraft>(key: K, value: FeedbackDraft[K]) => void;
  reset: (draft: FeedbackDraft) => void;
}

export const useFeedbackDraft = create<DraftStore>()((set) => ({
  draft: EMPTY_DRAFT,
  setField: (key, value) =>
    set((state) => ({ draft: { ...state.draft, [key]: value } as FeedbackDraft })),
  reset: (draft) => set({ draft }),
}));

/* The theme: light or dark, kept under the key the screenshots set. */
export type Theme = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

interface ThemeStore {
  theme: Theme;
  toggle: () => void;
}

function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export const useTheme = create<ThemeStore>()((set) => ({
  theme: readTheme(),
  toggle: () =>
    set((state) => {
      const next: Theme = state.theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // storage can be unavailable; the theme still applies for this page
      }
      document.documentElement.dataset.theme = next;
      return { theme: next };
    }),
}));
