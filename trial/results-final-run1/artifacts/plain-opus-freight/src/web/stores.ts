import { create } from "zustand";

type Values = Record<string, string | boolean>;

/** List page: filter drafts (typed, not yet applied), per resource. */
interface FilterState {
  drafts: Record<string, Record<string, string>>;
  setDraft: (resource: string, field: string, value: string) => void;
  resetDraft: (resource: string, values: Record<string, string>) => void;
}

export const useFilterStore = create<FilterState>((set) => ({
  drafts: {},
  setDraft: (resource, field, value) =>
    set((s) => ({ drafts: { ...s.drafts, [resource]: { ...s.drafts[resource], [field]: value } } })),
  resetDraft: (resource, values) => set((s) => ({ drafts: { ...s.drafts, [resource]: values } })),
}));

/** Form pages: values and errors of a form being filled, keyed by `<path>:new` or `<path>:<id>`. */
interface FormState {
  values: Record<string, Values>;
  errors: Record<string, Record<string, string>>;
  setValue: (key: string, field: string, value: string | boolean) => void;
  init: (key: string, values: Values) => void;
  setErrors: (key: string, errors: Record<string, string>) => void;
  clear: (key: string) => void;
}

export const useFormStore = create<FormState>((set) => ({
  values: {},
  errors: {},
  setValue: (key, field, value) =>
    set((s) => {
      const errs = { ...s.errors[key] };
      delete errs[field];
      return {
        values: { ...s.values, [key]: { ...s.values[key], [field]: value } },
        errors: { ...s.errors, [key]: errs },
      };
    }),
  init: (key, values) => set((s) => ({ values: { ...s.values, [key]: values }, errors: { ...s.errors, [key]: {} } })),
  setErrors: (key, errors) => set((s) => ({ errors: { ...s.errors, [key]: errors } })),
  clear: (key) =>
    set((s) => {
      const values = { ...s.values };
      const errors = { ...s.errors };
      delete values[key];
      delete errors[key];
      return { values, errors };
    }),
}));

/** Detail page: which row's delete dialog is open. */
interface DetailState {
  confirming: string | null;
  setConfirming: (id: string | null) => void;
}

export const useDetailStore = create<DetailState>((set) => ({
  confirming: null,
  setConfirming: (id) => set({ confirming: id }),
}));
