import { create } from "zustand";

// Filter drafts for the work order list: what is typed before Apply turns it into the URL.
export interface FilterDraft {
  q: string;
  status: string;
  priority: string;
  locationId: string;
  assigneeId: string;
  dueGte: string;
  dueLt: string;
}

export const EMPTY_FILTERS: FilterDraft = {
  q: "",
  status: "",
  priority: "",
  locationId: "",
  assigneeId: "",
  dueGte: "",
  dueLt: "",
};

export function filtersFromSearch(search: URLSearchParams): FilterDraft {
  return {
    q: search.get("q") ?? "",
    status: search.get("status") ?? "",
    priority: search.get("priority") ?? "",
    locationId: search.get("locationId") ?? "",
    assigneeId: search.get("assigneeId") ?? "",
    dueGte: search.get("dueBy.gte") ?? "",
    dueLt: search.get("dueBy.lt") ?? "",
  };
}

// The URL parameter names of the filters; an empty value means "no filter".
export function paramsFromFilters(filters: FilterDraft): Record<string, string> {
  return {
    q: filters.q,
    status: filters.status,
    priority: filters.priority,
    locationId: filters.locationId,
    assigneeId: filters.assigneeId,
    "dueBy.gte": filters.dueGte,
    "dueBy.lt": filters.dueLt,
  };
}

interface FilterState {
  draft: FilterDraft;
  setDraft: (patch: Partial<FilterDraft>) => void;
  reset: (draft: FilterDraft) => void;
}

export const useWorkOrderFilters = create<FilterState>((set) => ({
  draft: EMPTY_FILTERS,
  setDraft: (patch) => set((state) => ({ draft: { ...state.draft, ...patch } })),
  reset: (draft) => set({ draft }),
}));
