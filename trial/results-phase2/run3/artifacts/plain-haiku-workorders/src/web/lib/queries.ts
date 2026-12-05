import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api.ts';
import type { LocationRow, Move, Page, WorkOrderRow } from '../../shared/types.ts';

// Every work order query lives under the 'work-orders' key, every location query under 'locations',
// so one invalidation refreshes everything a change could have touched.

export function useWorkOrder(id: string) {
  return useQuery({
    queryKey: ['work-orders', 'detail', id],
    queryFn: () => api<WorkOrderRow>('GET', `/work-orders/${encodeURIComponent(id)}`),
  });
}

export function useLocation(id: string) {
  return useQuery({
    queryKey: ['locations', 'detail', id],
    queryFn: () => api<LocationRow>('GET', `/locations/${encodeURIComponent(id)}`),
  });
}

export function useLocationOptions() {
  return useQuery({
    queryKey: ['locations', 'options'],
    queryFn: () => api<Page<LocationRow>>('GET', '/locations?limit=100'),
  });
}

export function useWorkOrderMove() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, move }: { id: string; move: Move }) =>
      api<WorkOrderRow>('POST', `/work-orders/${encodeURIComponent(id)}/${move}`),
    onSuccess: (row) => {
      qc.setQueryData(['work-orders', 'detail', row.id], row);
      void qc.invalidateQueries({ queryKey: ['work-orders'] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
    },
  });
}
