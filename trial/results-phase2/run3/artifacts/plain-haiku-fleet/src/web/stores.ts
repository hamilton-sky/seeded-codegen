import { create } from "zustand";
import type { Filters } from "./filters";
import { emptyFilters } from "./filters";

// UI state the server never sees: filter drafts typed into a form before Apply.

interface ReadingsDraftState {
  draft: Filters;
  setDraft: (key: keyof Filters, value: string) => void;
  replace: (filters: Filters) => void;
}

export const useReadingsDraftStore = create<ReadingsDraftState>()((set) => ({
  draft: emptyFilters,
  setDraft: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } as Filters })),
  replace: (filters) => set({ draft: filters }),
}));

interface VansDraftState {
  fuel: string;
  setFuel: (fuel: string) => void;
}

export const useVansDraftStore = create<VansDraftState>()((set) => ({
  fuel: "",
  setFuel: (fuel) => set({ fuel }),
}));
