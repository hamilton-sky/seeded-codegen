import { create } from "zustand";

// Filter drafts: what the user has typed but not yet applied. The applied filters live in the URL.
export const READING_FILTER_KEYS = [
  "vanId",
  "driver",
  "readAt.gte",
  "readAt.lt",
  "odometerKm.gte",
  "odometerKm.lte",
] as const;

export type ReadingFilterKey = (typeof READING_FILTER_KEYS)[number];
export type ReadingFilters = Record<ReadingFilterKey, string>;

export function emptyReadingFilters(): ReadingFilters {
  return {
    vanId: "",
    driver: "",
    "readAt.gte": "",
    "readAt.lt": "",
    "odometerKm.gte": "",
    "odometerKm.lte": "",
  };
}

export function filtersFrom(params: URLSearchParams): ReadingFilters {
  const filters = emptyReadingFilters();
  for (const key of READING_FILTER_KEYS) {
    filters[key] = params.get(key) ?? "";
  }
  return filters;
}

export const useReadingFilters = create<{
  values: ReadingFilters;
  setValue: (key: ReadingFilterKey, value: string) => void;
  replace: (values: ReadingFilters) => void;
}>()((set) => ({
  values: emptyReadingFilters(),
  setValue: (key, value) => set((state) => ({ values: { ...state.values, [key]: value } })),
  replace: (values) => set({ values }),
}));

export const useVanFuelDraft = create<{ fuel: string; setFuel: (fuel: string) => void }>()((set) => ({
  fuel: "",
  setFuel: (fuel) => set({ fuel }),
}));
