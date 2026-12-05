import { create } from 'zustand';

/** The filter names as the API and the URL spell them. */
export const FILTER_KEYS = [
  'status',
  'category',
  'costCentreId',
  'claimantId',
  'amount.gte',
  'amount.lte',
  'spentOn.gte',
  'spentOn.lte',
] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];
export type FilterDraft = Record<FilterKey, string>;

export const EMPTY_FILTERS: FilterDraft = {
  status: '',
  category: '',
  costCentreId: '',
  claimantId: '',
  'amount.gte': '',
  'amount.lte': '',
  'spentOn.gte': '',
  'spentOn.lte': '',
};

export function draftFromParams(params: URLSearchParams): FilterDraft {
  const draft: FilterDraft = { ...EMPTY_FILTERS };
  for (const key of FILTER_KEYS) draft[key] = params.get(key) ?? '';
  return draft;
}

interface FilterState {
  /** What the filter form shows; applied to the URL only on Apply. */
  draft: FilterDraft;
  setField: (key: FilterKey, value: string) => void;
  replace: (draft: FilterDraft) => void;
}

export const useExpenseFilters = create<FilterState>()((set) => ({
  draft: EMPTY_FILTERS,
  setField: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
  replace: (draft) => set({ draft }),
}));
