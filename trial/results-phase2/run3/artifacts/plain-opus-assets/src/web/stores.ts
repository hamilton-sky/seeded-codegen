import { create } from "zustand";
import { ROLE_KEY, USER_KEY } from "./api.ts";

/** Who the UI acts as. Mirrors localStorage, which every request reads. */
type SessionState = {
  user: string;
  role: string;
  setUser: (user: string) => void;
  setRole: (role: string) => void;
};

function store(key: string, value: string) {
  if (value) localStorage.setItem(key, value);
  else localStorage.removeItem(key);
}

export const useSession = create<SessionState>((set) => ({
  user: localStorage.getItem(USER_KEY) ?? "",
  role: localStorage.getItem(ROLE_KEY) ?? "",
  setUser: (user) => {
    store(USER_KEY, user.trim());
    set({ user });
  },
  setRole: (role) => {
    store(ROLE_KEY, role);
    set({ role });
  },
}));

/** A filter form's draft values, before Apply. One small store per list page. */
export type FilterDraft = {
  values: Record<string, string>;
  set: (field: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
};

export function createFilterStore() {
  return create<FilterDraft>((set) => ({
    values: {},
    set: (field, value) => set((s) => ({ values: { ...s.values, [field]: value } })),
    reset: (values) => set({ values }),
  }));
}

/** A new-row form left half done survives moving away and back. One store per resource's new form. */
export type FormDraft = {
  values: Record<string, string>;
  set: (field: string, value: string) => void;
  clear: () => void;
};

export function createDraftStore() {
  return create<FormDraft>((set) => ({
    values: {},
    set: (field, value) => set((s) => ({ values: { ...s.values, [field]: value } })),
    clear: () => set({ values: {} }),
  }));
}
