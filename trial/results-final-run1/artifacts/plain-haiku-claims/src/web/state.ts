import { create, createStore } from "zustand";
import { persist } from "zustand/middleware";

export type Mode = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

function storedMode(): Mode {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** The light or dark theme. Stored under panel-frame-theme, where the page's bootstrap script reads it. */
export const useTheme = create<{ mode: Mode; toggle: () => void }>()((set, get) => ({
  mode: storedMode(),
  toggle: () => {
    const mode: Mode = get().mode === "light" ? "dark" : "light";
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // Private mode: the theme still applies for this visit.
    }
    document.documentElement.dataset.theme = mode;
    set({ mode });
  },
}));

/** Who the user says they are. The server never sees this store; it only becomes headers. */
export const useSession = create<{
  userId: string;
  role: string;
  setUserId: (userId: string) => void;
  setRole: (role: string) => void;
}>()(
  persist(
    (set) => ({
      userId: "",
      role: "",
      setUserId: (userId) => set({ userId }),
      setRole: (role) => set({ role }),
    }),
    { name: "claims-session" },
  ),
);

/** Filter drafts and applied filters of one list page. */
export type ListState = {
  draft: Record<string, string>;
  applied: Record<string, string>;
  setDraft: (name: string, value: string) => void;
  apply: () => void;
};

export function createListStore() {
  return createStore<ListState>()((set, get) => ({
    draft: {},
    applied: {},
    setDraft: (name, value) => set({ draft: { ...get().draft, [name]: value } }),
    apply: () => set({ applied: { ...get().draft } }),
  }));
}

/** The values of one form that is being filled in. */
export type FormState = {
  values: Record<string, string>;
  loaded: boolean;
  setValue: (name: string, value: string) => void;
  load: (values: Record<string, string>) => void;
};

export function createFormStore() {
  return createStore<FormState>()((set) => ({
    values: {},
    loaded: false,
    setValue: (name, value) => set((s) => ({ values: { ...s.values, [name]: value } })),
    load: (values) => set({ values, loaded: true }),
  }));
}
