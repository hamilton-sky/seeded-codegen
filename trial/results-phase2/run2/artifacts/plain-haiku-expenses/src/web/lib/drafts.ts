import { create } from 'zustand';

// Form drafts and filter drafts: UI state the server never sees. One store per page.

export type Draft = Record<string, string>;

interface DraftState {
  values: Draft;
  errors: Record<string, string>;
  formError: string | null;
  ready: boolean;
  setField: (key: string, value: string) => void;
  replace: (values: Draft) => void;
  setErrors: (errors: Record<string, string>) => void;
  setFormError: (message: string | null) => void;
}

export function createDraftStore() {
  return create<DraftState>()((set) => ({
    values: {},
    errors: {},
    formError: null,
    ready: false,
    setField: (key, value) =>
      set((state) => {
        const errors = { ...state.errors };
        delete errors[key];
        return { values: { ...state.values, [key]: value }, errors };
      }),
    replace: (values) => set({ values, errors: {}, formError: null, ready: true }),
    setErrors: (errors) => set({ errors }),
    setFormError: (formError) => set({ formError }),
  }));
}
