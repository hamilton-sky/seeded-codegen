import { create } from "zustand";

/** Filter drafts of one list page: what is typed before Apply. */
type FilterDraftState = {
  values: Record<string, string>;
  set: (key: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
};

function filterStore() {
  return create<FilterDraftState>((set) => ({
    values: {},
    set: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    reset: (values) => set({ values }),
  }));
}

export const useIngredientFilters = filterStore();
export const useDishFilters = filterStore();
export const useDishLineFilters = filterStore();

/** A form being filled in. */
type FormDraftState = {
  values: Record<string, string>;
  errors: Record<string, string>;
  set: (key: string, value: string) => void;
  reset: (values: Record<string, string>) => void;
  setErrors: (errors: Record<string, string>) => void;
};

function formStore() {
  return create<FormDraftState>((set) => ({
    values: {},
    errors: {},
    set: (key, value) =>
      set((s) => {
        const errors = { ...s.errors };
        delete errors[key];
        return { values: { ...s.values, [key]: value }, errors };
      }),
    reset: (values) => set({ values, errors: {} }),
    setErrors: (errors) => set({ errors }),
  }));
}

export const useIngredientForm = formStore();
export const useDishForm = formStore();
export const useDishLineForm = formStore();

/** The mobile navigation drawer. */
export const useNav = create<{ open: boolean; toggle: () => void; close: () => void }>((set) => ({
  open: false,
  toggle: () => set((s) => ({ open: !s.open })),
  close: () => set({ open: false }),
}));
