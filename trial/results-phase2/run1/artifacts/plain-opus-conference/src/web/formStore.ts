import { useState } from "react";
import { create } from "zustand";

export interface FormState<V> {
  values: V;
  errors: Record<string, string>;
  formError: string | null;
  loaded: boolean;
  set: <K extends keyof V>(field: K, value: V[K]) => void;
  load: (values: V) => void;
  fail: (errors: Record<string, string>, formError?: string | null) => void;
}

/** A small Zustand store for one form, created when the page mounts: a half-done form stays put while the page lives. */
export function useFormStore<V extends object>(initial: V) {
  const [store] = useState(() =>
    create<FormState<V>>((set) => ({
      values: initial,
      errors: {},
      formError: null,
      loaded: false,
      set: (field, value) =>
        set((s) => {
          const errors = { ...s.errors };
          delete errors[field as string];
          return { values: { ...s.values, [field]: value }, errors };
        }),
      load: (values) => set({ values, loaded: true }),
      fail: (errors, formError = null) => set({ errors, formError }),
    })),
  );
  return store();
}
