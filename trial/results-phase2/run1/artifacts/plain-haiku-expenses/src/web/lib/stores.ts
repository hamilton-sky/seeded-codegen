import { create } from "zustand";
import { queryClient } from "./query-client.ts";

// Who the UI acts as. Lives in localStorage so a reload keeps it.
interface SessionState {
  userId: string | null;
  role: string | null;
  signIn: (userId: string, role: string) => void;
}

export const useSession = create<SessionState>()((set) => ({
  userId: localStorage.getItem("codegen-user-id") || null,
  role: localStorage.getItem("codegen-user-role") || null,
  signIn: (userId, role) => {
    const id = userId.trim();
    if (id) localStorage.setItem("codegen-user-id", id);
    else localStorage.removeItem("codegen-user-id");
    if (role) localStorage.setItem("codegen-user-role", role);
    else localStorage.removeItem("codegen-user-role");
    set({ userId: id || null, role: role || null });
    void queryClient.invalidateQueries();
  },
}));

// Filter drafts on the expenses list: typed, but only applied on Apply.
export interface FilterDraft {
  status: string;
  category: string;
  costCentreId: string;
  claimantId: string;
  amountMin: string;
  amountMax: string;
  spentOnMin: string;
  spentOnMax: string;
}

export const emptyDraft: FilterDraft = {
  status: "",
  category: "",
  costCentreId: "",
  claimantId: "",
  amountMin: "",
  amountMax: "",
  spentOnMin: "",
  spentOnMax: "",
};

interface FilterState {
  draft: FilterDraft;
  setField: (field: keyof FilterDraft, value: string) => void;
  replace: (draft: FilterDraft) => void;
}

export const useExpenseFilters = create<FilterState>()((set) => ({
  draft: emptyDraft,
  setField: (field, value) => set((state) => ({ draft: { ...state.draft, [field]: value } })),
  replace: (draft) => set({ draft }),
}));
