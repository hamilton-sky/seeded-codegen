import { create } from "zustand";

type Values = Record<string, string>;

export type DraftState = {
  drafts: Record<string, Values>;
  init: (key: string, values: Values) => void;
  set: (key: string, field: string, value: string) => void;
  clear: (key: string) => void;
};

/** A page's half-done forms, keyed by "new" or the row id being edited. */
export function createDraftStore() {
  return create<DraftState>((set) => ({
    drafts: {},
    init: (key, values) => set((s) => (s.drafts[key] ? s : { drafts: { ...s.drafts, [key]: values } })),
    set: (key, field, value) =>
      set((s) => ({ drafts: { ...s.drafts, [key]: { ...(s.drafts[key] ?? {}), [field]: value } } })),
    clear: (key) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[key];
        return { drafts: next };
      }),
  }));
}

export type FilterState = {
  draft: Values;
  setField: (field: string, value: string) => void;
  load: (values: Values) => void;
};

/** A list page's filter form while it is being typed, before Apply. */
export function createFilterStore() {
  return create<FilterState>((set) => ({
    draft: {},
    setField: (field, value) => set((s) => ({ draft: { ...s.draft, [field]: value } })),
    load: (values) => set({ draft: values }),
  }));
}

export const volunteerDrafts = createDraftStore();
export const shiftDrafts = createDraftStore();
export const signupDrafts = createDraftStore();
export const shiftFilters = createFilterStore();
export const signupFilters = createFilterStore();

type SessionState = { userId: string; role: string; setSession: (userId: string, role: string) => void };

export const useSession = create<SessionState>((set) => ({
  userId: localStorage.getItem("codegen-user-id") ?? "",
  role: localStorage.getItem("codegen-user-role") ?? "",
  setSession: (userId, role) => {
    if (userId) localStorage.setItem("codegen-user-id", userId);
    else localStorage.removeItem("codegen-user-id");
    if (userId && role) localStorage.setItem("codegen-user-role", role);
    else localStorage.removeItem("codegen-user-role");
    set({ userId, role: userId ? role : "" });
  },
}));
