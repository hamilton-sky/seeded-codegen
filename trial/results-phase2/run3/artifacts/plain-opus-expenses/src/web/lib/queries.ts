import { useQuery } from "@tanstack/react-query";
import type { CostCentre } from "../../shared/costCentres.ts";
import { api } from "./api.ts";

export const keys = {
  centres: ["cost-centres"] as const,
  centre: (id: string) => ["cost-centres", "one", id] as const,
  centreExpenses: (id: string) => ["cost-centres", "one", id, "expenses"] as const,
  expenseList: (query: string) => ["expenses", "list", query] as const,
  expense: (id: string) => ["expenses", "one", id] as const,
};

export function useCostCentres() {
  return useQuery({ queryKey: keys.centres, queryFn: () => api<CostCentre[]>("/cost-centres") });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}
