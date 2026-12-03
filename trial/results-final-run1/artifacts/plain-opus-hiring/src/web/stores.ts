import { create, type StoreApi, type UseBoundStore } from "zustand";
import { persist } from "zustand/middleware";

export type StaffRole = "" | "recruiter" | "interviewer" | "manager";

/** Who the UI says it is when it calls the API. Kept in localStorage. */
export const useIdentity = create<{
  userId: string;
  role: StaffRole;
  set: (patch: { userId?: string; role?: StaffRole }) => void;
}>()(
  persist(
    (set) => ({
      userId: "admin",
      role: "manager",
      set: (patch) => set(patch),
    }),
    { name: "hiring-identity", partialize: (s) => ({ userId: s.userId, role: s.role }) },
  ),
);

export type FilterStore = {
  drafts: Record<string, string>;
  setDraft: (field: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
};

function makeFilterStore() {
  return create<FilterStore>()((set) => ({
    drafts: {},
    setDraft: (field, value) => set((s) => ({ drafts: { ...s.drafts, [field]: value } })),
    reset: (values) => set({ drafts: values }),
  }));
}

/** One small filter-draft store per list page. */
const filterStores = new Map<string, UseBoundStore<StoreApi<FilterStore>>>();
export function filterStoreFor(path: string) {
  let s = filterStores.get(path);
  if (!s) {
    s = makeFilterStore();
    filterStores.set(path, s);
  }
  return s;
}

export type FormValues = Record<string, string | boolean>;
export type FormStore = {
  /** Half-done forms, by `<path>:new` or `<path>:<id>`. */
  drafts: Record<string, FormValues>;
  setDraft: (key: string, values: FormValues) => void;
  clear: (key: string) => void;
};

function makeFormStore() {
  return create<FormStore>()((set) => ({
    drafts: {},
    setDraft: (key, values) => set((s) => ({ drafts: { ...s.drafts, [key]: values } })),
    clear: (key) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[key];
        return { drafts: next };
      }),
  }));
}

/** One small form-draft store per resource's form pages. */
const formStores = new Map<string, UseBoundStore<StoreApi<FormStore>>>();
export function formStoreFor(path: string) {
  let s = formStores.get(path);
  if (!s) {
    s = makeFormStore();
    formStores.set(path, s);
  }
  return s;
}
