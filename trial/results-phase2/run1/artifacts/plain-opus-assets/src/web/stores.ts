import { create, type StoreApi, type UseBoundStore } from "zustand";

/** Filter drafts of one list page: what is typed, before Apply. */
export type FilterState = {
  draft: Record<string, string>;
  set: (field: string, value: string) => void;
  load: (values: Record<string, string>) => void;
};
export type FilterStore = UseBoundStore<StoreApi<FilterState>>;

export function createFilterStore(): FilterStore {
  return create<FilterState>((set) => ({
    draft: {},
    set: (field, value) => set((s) => ({ draft: { ...s.draft, [field]: value } })),
    load: (values) => set({ draft: values }),
  }));
}

/** A form of one resource: values (kept when the page is left half done), and its errors. */
export type FormState = {
  key: string | null;
  values: Record<string, string>;
  errors: Record<string, string>;
  formError: string | null;
  start: (key: string, values: Record<string, string>) => void;
  set: (field: string, value: string) => void;
  setErrors: (errors: Record<string, string>) => void;
  setFormError: (message: string | null) => void;
  reset: () => void;
};
export type FormStore = UseBoundStore<StoreApi<FormState>>;

export function createFormStore(): FormStore {
  return create<FormState>((set) => ({
    key: null,
    values: {},
    errors: {},
    formError: null,
    start: (key, values) => set({ key, values, errors: {}, formError: null }),
    set: (field, value) =>
      set((s) => {
        const errors = { ...s.errors };
        delete errors[field];
        return { values: { ...s.values, [field]: value }, errors };
      }),
    setErrors: (errors) => set({ errors }),
    setFormError: (formError) => set({ formError }),
    reset: () => set({ key: null, values: {}, errors: {}, formError: null }),
  }));
}

/** Per-page stores: a small store per page, not one global one. */
export const filterStores = {
  people: createFilterStore(),
  laptops: createFilterStore(),
  "licence-seats": createFilterStore(),
};

export const formStores = {
  people: createFormStore(),
  laptops: createFormStore(),
  licences: createFormStore(),
  "licence-seats": createFormStore(),
};
