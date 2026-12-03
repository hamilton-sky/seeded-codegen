/** One small zustand store per list page: the filter values typed in but not yet applied. */

import { create } from "zustand";
import { resources } from "../resources";

export interface FilterDraft {
  values: Record<string, string>;
  setValue: (name: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
}

export function createFilterDraft() {
  return create<FilterDraft>()((set) => ({
    values: {},
    setValue: (name, value) => set((state) => ({ values: { ...state.values, [name]: value } })),
    replace: (values) => set({ values }),
  }));
}

export const filterDrafts: Record<string, ReturnType<typeof createFilterDraft>> = Object.fromEntries(
  resources.map((resource): [string, ReturnType<typeof createFilterDraft>] => [resource.path, createFilterDraft()]),
);
