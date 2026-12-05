import { create } from 'zustand';

// The filter form on the work orders page: what is typed, before Apply puts it in the URL.
export const FILTER_FIELDS = ['q', 'status', 'priority', 'locationId', 'assigneeId', 'dueBy.gte', 'dueBy.lt'] as const;
export type FilterKey = (typeof FILTER_FIELDS)[number];
export type FilterDraft = Record<FilterKey, string>;

export const EMPTY_FILTERS: FilterDraft = {
  q: '',
  status: '',
  priority: '',
  locationId: '',
  assigneeId: '',
  'dueBy.gte': '',
  'dueBy.lt': '',
};

export function filtersFromParams(params: URLSearchParams): FilterDraft {
  const draft: FilterDraft = { ...EMPTY_FILTERS };
  for (const key of FILTER_FIELDS) draft[key] = params.get(key) ?? '';
  return draft;
}

interface FilterStore {
  draft: FilterDraft;
  setField: (key: FilterKey, value: string) => void;
  load: (draft: FilterDraft) => void;
}

export const useWorkOrderFilters = create<FilterStore>()((set) => ({
  draft: EMPTY_FILTERS,
  setField: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
  load: (draft) => set({ draft }),
}));
