// A resource's UI state: what its pages hold that the server never sees. The filters the list shows and the ones
// typed into the FilterBar before Apply, the rows ticked on the list, and the new-row form a person left half done.
// One small Zustand store per resource page file (src/web/<n>.tsx makes it); it lives as long as the browser tab,
// so it survives moving between pages and is gone on a reload. Server data is not here: that is cache.ts.
// No DOM or React here, so node --test can run it. Copied as is into every --ui app (src/web/runtime/store.ts).
import { createStore, type StoreApi } from "zustand/vanilla";
import type { FormValues } from "./form.ts";

export type PageState = {
  /** The filters the list is showing. */
  filters: Record<string, string>;
  /** What the FilterBar's controls hold until Apply. */
  filterDraft: Record<string, string>;
  /** The ids of the rows ticked on the list, in the order they were ticked. */
  selected: string[];
  /** The new-row form as it was left, or null when there is none. */
  formDraft: FormValues | null;
  setFilterDraft: (name: string, value: string) => void;
  /** Shows no filters and empties the draft. */
  clearFilters: () => void;
  /** Shows the draft's filters; the selection is cleared, since the rows it named may no longer be shown. */
  applyFilters: () => void;
  toggleSelected: (id: string) => void;
  /** Ticks exactly these rows (an empty list clears the selection). */
  setSelected: (ids: string[]) => void;
  saveFormDraft: (values: FormValues) => void;
  clearFormDraft: () => void;
};

export type PageStore = StoreApi<PageState>;

/** A fresh store for one resource's pages: no filters, nothing ticked, no draft. */
export function createPageStore(): PageStore {
  return createStore<PageState>()((set) => ({
    filters: {},
    filterDraft: {},
    selected: [],
    formDraft: null,
    setFilterDraft: (name, value) => set((s) => ({ filterDraft: { ...s.filterDraft, [name]: value } })),
    clearFilters: () => set({ filters: {}, filterDraft: {}, selected: [] }),
    applyFilters: () => set((s) => ({ filters: { ...s.filterDraft }, selected: [] })),
    toggleSelected: (id) => set((s) => ({ selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id] })),
    setSelected: (ids) => set({ selected: [...new Set(ids)] }),
    saveFormDraft: (values) => set({ formDraft: { ...values } }),
    clearFormDraft: () => set({ formDraft: null }),
  }));
}

/** The ticked rows that are among `shown`, in `shown`'s order: a tick on a row no longer listed does not count. */
export function selectedAmong(selected: string[], shown: { id: string }[]): string[] {
  const ticked = new Set(selected);
  return shown.filter((r) => ticked.has(r.id)).map((r) => r.id);
}
