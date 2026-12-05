import { useQuery } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import type { CostCentre } from "../../shared/cost-centres.ts";
import type { Expense, ExpensePage } from "../../shared/expenses.ts";
import type { Upload } from "../../shared/files.ts";
import { api } from "./api.ts";

export const keys = {
  costCentres: ["cost-centres"] as const,
  costCentreList: ["cost-centres", "list"] as const,
  costCentre: (id: string) => ["cost-centres", "detail", id] as const,
  expenses: ["expenses"] as const,
  expenseList: (query: string) => ["expenses", "list", query] as const,
  expense: (id: string) => ["expenses", "detail", id] as const,
  centreExpenses: (id: string) => ["expenses", "by-centre", id] as const,
  file: (id: string) => ["files", id] as const,
};

export function useCostCentres() {
  return useQuery({ queryKey: keys.costCentreList, queryFn: () => api<CostCentre[]>("/cost-centres") });
}

export function useCostCentre(id: string) {
  return useQuery({ queryKey: keys.costCentre(id), queryFn: () => api<CostCentre>(`/cost-centres/${encodeURIComponent(id)}`) });
}

export function useCentreExpenses(id: string) {
  return useQuery({
    queryKey: keys.centreExpenses(id),
    queryFn: () => api<Expense[]>(`/cost-centres/${encodeURIComponent(id)}/expenses`),
  });
}

export function useExpenses(query: string) {
  return useQuery({ queryKey: keys.expenseList(query), queryFn: () => api<ExpensePage>(`/expenses?${query}`) });
}

export function useExpense(id: string) {
  return useQuery({ queryKey: keys.expense(id), queryFn: () => api<Expense>(`/expenses/${encodeURIComponent(id)}`) });
}

export function useFileInfo(id: string | null) {
  return useQuery({
    queryKey: keys.file(id ?? ""),
    queryFn: () => api<Upload>(`/files/${encodeURIComponent(id ?? "")}/info`),
    enabled: Boolean(id),
    staleTime: Infinity,
  });
}

/** Anything about expenses changed: lists, totals and details may be stale. */
export function invalidateExpenses(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: keys.expenses });
  void qc.invalidateQueries({ queryKey: keys.costCentres });
}
