import { create } from "zustand";

// UI state the server never sees: filter drafts (what the form shows before Apply)
// and the recipe line being typed. One small store per page.

export interface IngredientFilters {
  unit: string;
  q: string;
}

export const emptyIngredientFilters: IngredientFilters = { unit: "", q: "" };

export const useIngredientFilters = create<{
  draft: IngredientFilters;
  setDraft: (patch: Partial<IngredientFilters>) => void;
  replaceDraft: (next: IngredientFilters) => void;
}>()((set) => ({
  draft: emptyIngredientFilters,
  setDraft: (patch) => set((state) => ({ draft: { ...state.draft, ...patch } })),
  replaceDraft: (next) => set({ draft: next }),
}));

export interface DishFilters {
  section: string;
  status: string;
  lowMargin: string;
  priceMin: string;
  priceMax: string;
  marginMin: string;
  marginMax: string;
  q: string;
}

export const emptyDishFilters: DishFilters = {
  section: "",
  status: "",
  lowMargin: "",
  priceMin: "",
  priceMax: "",
  marginMin: "",
  marginMax: "",
  q: "",
};

export const useDishFilters = create<{
  draft: DishFilters;
  setDraft: (patch: Partial<DishFilters>) => void;
  replaceDraft: (next: DishFilters) => void;
}>()((set) => ({
  draft: emptyDishFilters,
  setDraft: (patch) => set((state) => ({ draft: { ...state.draft, ...patch } })),
  replaceDraft: (next) => set({ draft: next }),
}));

export interface RecipeDraft {
  ingredientId: string;
  quantity: string;
}

export const useRecipeDraft = create<{
  draft: RecipeDraft;
  setDraft: (patch: Partial<RecipeDraft>) => void;
  reset: () => void;
}>()((set) => ({
  draft: { ingredientId: "", quantity: "" },
  setDraft: (patch) => set((state) => ({ draft: { ...state.draft, ...patch } })),
  reset: () => set({ draft: { ingredientId: "", quantity: "" } }),
}));
