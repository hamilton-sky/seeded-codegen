import { create } from "zustand";
import { USER_KEY, ROLE_KEY, currentSession } from "./api.ts";

export const THEME_KEY = "panel-frame-theme";
export type ThemeMode = "light" | "dark";

function initialTheme(): ThemeMode {
  const fromDom = document.documentElement.dataset.theme;
  if (fromDom === "light" || fromDom === "dark") return fromDom;
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    /* ignore */
  }
  return "light";
}

function applyTheme(mode: ThemeMode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
}

/** The light/dark switch, kept under localStorage["panel-frame-theme"]. */
export const useThemeStore = create<{ mode: ThemeMode; toggle: () => void }>((set, get) => {
  const mode = initialTheme();
  applyTheme(mode);
  return {
    mode,
    toggle: () => {
      const next: ThemeMode = get().mode === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* ignore */
      }
      applyTheme(next);
      set({ mode: next });
    },
  };
});

/** Who the UI acts as. */
export const useSessionStore = create<{
  userId: string | null;
  role: string | null;
  signIn: (userId: string, role: string | null) => void;
  signOut: () => void;
}>((set) => ({
  ...currentSession(),
  signIn: (userId, role) => {
    localStorage.setItem(USER_KEY, userId);
    if (role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ userId, role });
  },
  signOut: () => {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ROLE_KEY);
    set({ userId: null, role: null });
  },
}));

type Values = Record<string, string>;
export const NO_VALUES: Values = Object.freeze({}) as Values;

/** List pages: filter drafts (as typed) and the filters applied with Apply. */
export const useListFilterStore = create<{
  drafts: Record<string, Values>;
  applied: Record<string, Values>;
  setDraft: (resource: string, field: string, value: string) => void;
  apply: (resource: string) => void;
}>((set) => ({
  drafts: {},
  applied: {},
  setDraft: (resource, field, value) =>
    set((s) => ({ drafts: { ...s.drafts, [resource]: { ...s.drafts[resource], [field]: value } } })),
  apply: (resource) => set((s) => ({ applied: { ...s.applied, [resource]: { ...(s.drafts[resource] ?? {}) } } })),
}));

/** New-row forms: what was typed so far, kept while moving around the app until it is created. */
export const useNewFormStore = create<{
  drafts: Record<string, Values>;
  setField: (resource: string, field: string, value: string) => void;
  clear: (resource: string) => void;
}>((set) => ({
  drafts: {},
  setField: (resource, field, value) =>
    set((s) => ({ drafts: { ...s.drafts, [resource]: { ...s.drafts[resource], [field]: value } } })),
  clear: (resource) =>
    set((s) => {
      const drafts = { ...s.drafts };
      delete drafts[resource];
      return { drafts };
    }),
}));
