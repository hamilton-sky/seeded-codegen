import { create, type StoreApi, type UseBoundStore } from "zustand";
import { ROLE_KEY, USER_KEY } from "./api.ts";

/* Small stores for UI state the server never sees: one per page kind and resource. */

export type Filters = Record<string, string>;
type FilterState = {
  draft: Filters;
  applied: Filters;
  setDraft: (name: string, value: string) => void;
  apply: () => void;
};

const filterStores = new Map<string, UseBoundStore<StoreApi<FilterState>>>();
export function filterStore(path: string) {
  let s = filterStores.get(path);
  if (!s) {
    s = create<FilterState>((set) => ({
      draft: {},
      applied: {},
      setDraft: (name, value) => set((st) => ({ draft: { ...st.draft, [name]: value } })),
      apply: () => set((st) => ({ applied: { ...st.draft } })),
    }));
    filterStores.set(path, s);
  }
  return s;
}

export type FormValues = Record<string, string | boolean>;
type FormState = {
  values: FormValues;
  errors: Record<string, string>;
  formError: string | null;
  loadedFor: string | null;
  setValue: (name: string, value: string | boolean) => void;
  reset: (values: FormValues, loadedFor: string | null) => void;
  setErrors: (errors: Record<string, string>, formError: string | null) => void;
};

const formStores = new Map<string, UseBoundStore<StoreApi<FormState>>>();
export function formStore(key: string) {
  let s = formStores.get(key);
  if (!s) {
    s = create<FormState>((set) => ({
      values: {},
      errors: {},
      formError: null,
      loadedFor: null,
      setValue: (name, value) =>
        set((st) => {
          const errors = { ...st.errors };
          delete errors[name];
          return { values: { ...st.values, [name]: value }, errors };
        }),
      reset: (values, loadedFor) => set({ values, errors: {}, formError: null, loadedFor }),
      setErrors: (errors, formError) => set({ errors, formError }),
    }));
    formStores.set(key, s);
  }
  return s;
}

type SessionState = {
  userId: string;
  role: string;
  setSession: (userId: string, role: string) => void;
};

export const useSession = create<SessionState>((set) => ({
  userId: localStorage.getItem(USER_KEY) ?? "",
  role: localStorage.getItem(ROLE_KEY) ?? "",
  setSession: (userId, role) => {
    if (userId) localStorage.setItem(USER_KEY, userId);
    else localStorage.removeItem(USER_KEY);
    if (role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ userId, role });
  },
}));
