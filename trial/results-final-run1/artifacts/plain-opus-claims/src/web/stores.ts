import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Who the person at the desk is; sent as x-user-id / x-user-role. Never sent to the server as data. */
type Identity = { userId: string; role: string; set: (p: Partial<{ userId: string; role: string }>) => void };

export const useIdentity = create<Identity>()(
  persist(
    (set) => ({
      userId: "manager",
      role: "manager",
      set: (p) => set(p),
    }),
    { name: "claims-office-identity", partialize: (s) => ({ userId: s.userId, role: s.role }) },
  ),
);

export type ThemeMode = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

function initialTheme(): ThemeMode {
  const fromDom = document.documentElement.dataset.theme;
  if (fromDom === "dark" || fromDom === "light") return fromDom;
  return "light";
}

export const useThemeMode = create<{ mode: ThemeMode; toggle: () => void }>((set, get) => ({
  mode: initialTheme(),
  toggle: () => {
    const mode: ThemeMode = get().mode === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* storage may be unavailable */
    }
    document.documentElement.dataset.theme = mode;
    set({ mode });
  },
}));

/** Filter drafts (what is typed) and applied filters (what the list shows), one small store per list page. */
type FilterState = {
  draft: Record<string, string>;
  applied: Record<string, string>;
  setDraft: (name: string, value: string) => void;
  apply: () => void;
  clear: () => void;
};

const filterStores = new Map<string, ReturnType<typeof makeFilterStore>>();

function makeFilterStore() {
  return create<FilterState>((set, get) => ({
    draft: {},
    applied: {},
    setDraft: (name, value) => set({ draft: { ...get().draft, [name]: value } }),
    apply: () => set({ applied: { ...get().draft } }),
    clear: () => set({ draft: {}, applied: {} }),
  }));
}

export function filterStore(path: string) {
  let s = filterStores.get(path);
  if (!s) {
    s = makeFilterStore();
    filterStores.set(path, s);
  }
  return s;
}

/** A form's values and errors while it is being filled in, one store per form page. */
type FormState = {
  values: Record<string, string>;
  fieldErrors: Record<string, string>;
  formError: string | null;
  setValue: (name: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
  setErrors: (fieldErrors: Record<string, string>, formError: string | null) => void;
};

const formStores = new Map<string, ReturnType<typeof makeFormStore>>();

function makeFormStore() {
  return create<FormState>((set, get) => ({
    values: {},
    fieldErrors: {},
    formError: null,
    setValue: (name, value) => {
      const fieldErrors = { ...get().fieldErrors };
      delete fieldErrors[name];
      set({ values: { ...get().values, [name]: value }, fieldErrors });
    },
    reset: (values) => set({ values, fieldErrors: {}, formError: null }),
    setErrors: (fieldErrors, formError) => set({ fieldErrors, formError }),
  }));
}

export function formStore(key: string) {
  let s = formStores.get(key);
  if (!s) {
    s = makeFormStore();
    formStores.set(key, s);
  }
  return s;
}
