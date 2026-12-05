import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api';
import type { CostCentre, Expense } from '../shared/models.ts';

export interface ExpensePage {
  items: Expense[];
  total: number;
}

export function useCostCentres() {
  return useQuery({
    queryKey: ['cost-centres'],
    queryFn: () => apiFetch<CostCentre[]>('GET', '/cost-centres'),
  });
}

export function useCostCentre(id: string | undefined) {
  return useQuery({
    queryKey: ['cost-centres', id],
    queryFn: () => apiFetch<CostCentre>('GET', `/cost-centres/${id}`),
    enabled: id !== undefined,
  });
}

export function useCentreExpenses(id: string) {
  return useQuery({
    queryKey: ['cost-centres', id, 'expenses'],
    queryFn: () => apiFetch<ExpensePage>('GET', `/cost-centres/${id}/expenses`),
  });
}

export function useExpenses(qs: string) {
  return useQuery({
    queryKey: ['expenses', 'list', qs],
    queryFn: () => apiFetch<ExpensePage>('GET', `/expenses?${qs}`),
  });
}

export function useExpense(id: string | undefined) {
  return useQuery({
    queryKey: ['expenses', 'one', id],
    queryFn: () => apiFetch<Expense>('GET', `/expenses/${id}`),
    enabled: id !== undefined,
  });
}

/** After any change, every cost centre and expense view is stale. */
export function useInvalidateAll(): () => void {
  const queries = useQueryClient();
  return () => {
    void queries.invalidateQueries({ queryKey: ['cost-centres'] });
    void queries.invalidateQueries({ queryKey: ['expenses'] });
  };
}
