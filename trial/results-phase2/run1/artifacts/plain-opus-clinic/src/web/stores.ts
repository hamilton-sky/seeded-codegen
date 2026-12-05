import { create } from "zustand";
import { readStorage, ROLE_KEY, USER_KEY } from "./api.ts";

/* Who the UI acts as: kept in localStorage, starts with nobody signed in. */
type SessionState = {
  userId: string;
  role: string;
  signIn: (userId: string, role: string) => void;
  signOut: () => void;
};

export const useSession = create<SessionState>((set) => ({
  userId: readStorage(USER_KEY),
  role: readStorage(ROLE_KEY),
  signIn: (userId, role) => {
    try {
      localStorage.setItem(USER_KEY, userId);
      if (role) localStorage.setItem(ROLE_KEY, role);
      else localStorage.removeItem(ROLE_KEY);
    } catch {
      /* storage unavailable */
    }
    set({ userId, role });
  },
  signOut: () => {
    try {
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem(ROLE_KEY);
    } catch {
      /* storage unavailable */
    }
    set({ userId: "", role: "" });
  },
}));

/* Light or dark, mirrored on <html data-theme> and in localStorage. */
export type Mode = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

type ThemeState = { mode: Mode; toggle: () => void };

export const useThemeMode = create<ThemeState>((set, get) => ({
  mode: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  toggle: () => {
    const mode: Mode = get().mode === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* storage unavailable */
    }
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
    set({ mode });
  },
}));

/* Forms left half done, per form. */
type DraftState = {
  drafts: Record<string, Record<string, string>>;
  setField: (form: string, field: string, value: string, base: Record<string, string>) => void;
  clear: (form: string) => void;
};

export const useDrafts = create<DraftState>((set) => ({
  drafts: {},
  setField: (form, field, value, base) =>
    set((s) => ({ drafts: { ...s.drafts, [form]: { ...(s.drafts[form] ?? base), [field]: value } } })),
  clear: (form) =>
    set((s) => {
      const next = { ...s.drafts };
      delete next[form];
      return { drafts: next };
    }),
}));

/* Filter drafts of a list page: applied only on Apply. */
type FilterState = {
  draft: Record<string, string>;
  setField: (field: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
};

export const useAppointmentFilters = create<FilterState>((set) => ({
  draft: {},
  setField: (field, value) => set((s) => ({ draft: { ...s.draft, [field]: value } })),
  reset: (values) => set({ draft: values }),
}));
