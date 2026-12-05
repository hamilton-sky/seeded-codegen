import { create } from "zustand";

// Filter drafts: what the user is typing in a filter form, before Apply puts it in the URL.

export const FILTER_KEYS = [
  "vanId",
  "driver",
  "readAt.gte",
  "readAt.lt",
  "odometerKm.gte",
  "odometerKm.lte",
] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];
export type ReadingFilters = Record<FilterKey, string>;

export const NO_FILTERS: ReadingFilters = {
  vanId: "",
  driver: "",
  "readAt.gte": "",
  "readAt.lt": "",
  "odometerKm.gte": "",
  "odometerKm.lte": "",
};

export function filtersFrom(params: URLSearchParams): ReadingFilters {
  const filters: ReadingFilters = { ...NO_FILTERS };
  for (const key of FILTER_KEYS) {
    filters[key] = params.get(key) ?? "";
  }
  return filters;
}

interface ReadingDraftState {
  draft: ReadingFilters;
  patch: (change: Partial<ReadingFilters>) => void;
  reset: (filters: ReadingFilters) => void;
}

export const useReadingDraft = create<ReadingDraftState>()((set) => ({
  draft: NO_FILTERS,
  patch: (change) => set((state) => ({ draft: { ...state.draft, ...change } })),
  reset: (filters) => set({ draft: filters }),
}));

interface VanDraftState {
  fuel: string;
  setFuel: (fuel: string) => void;
}

export const useVanFilterDraft = create<VanDraftState>()((set) => ({
  fuel: "",
  setFuel: (fuel) => set({ fuel }),
}));
