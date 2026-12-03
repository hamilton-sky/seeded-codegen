import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { ResourcePath } from "./resources";

/** Filter drafts of one list page: what is typed but not yet applied. */
export interface FilterDraftState {
  drafts: Record<string, string>;
  setDraft: (field: string, value: string) => void;
  resetDrafts: (values: Record<string, string>) => void;
}

/** A form's half-done values and its client-side errors. */
export interface FormDraftState {
  values: Record<string, string>;
  errors: Record<string, string>;
  key: string | null;
  start: (key: string, values: Record<string, string>) => void;
  setValue: (field: string, value: string) => void;
  setErrors: (errors: Record<string, string>) => void;
  clear: () => void;
}

function makeFilterStore() {
  return create<FilterDraftState>((set) => ({
    drafts: {},
    setDraft: (field, value) => set((s) => ({ drafts: { ...s.drafts, [field]: value } })),
    resetDrafts: (values) => set({ drafts: values }),
  }));
}

function makeFormStore() {
  return create<FormDraftState>((set) => ({
    values: {},
    errors: {},
    key: null,
    start: (key, values) => set({ key, values, errors: {} }),
    setValue: (field, value) =>
      set((s) => {
        const errors = { ...s.errors };
        delete errors[field];
        return { values: { ...s.values, [field]: value }, errors };
      }),
    setErrors: (errors) => set({ errors }),
    clear: () => set({ key: null, values: {}, errors: {} }),
  }));
}

const filterStores = new Map<ResourcePath, UseBoundStore<StoreApi<FilterDraftState>>>();
const formStores = new Map<ResourcePath, UseBoundStore<StoreApi<FormDraftState>>>();

export function filterStore(path: ResourcePath) {
  let store = filterStores.get(path);
  if (!store) {
    store = makeFilterStore();
    filterStores.set(path, store);
  }
  return store;
}

export function formStore(path: ResourcePath) {
  let store = formStores.get(path);
  if (!store) {
    store = makeFormStore();
    formStores.set(path, store);
  }
  return store;
}
