import { useQuery } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import type { CommentRecord, LocationRecord, Page, WorkOrderRecord } from "../../shared/models.ts";
import { api, withQuery } from "./api.ts";
import { useSession } from "./session.ts";

export type ListParams = Record<string, string | number | undefined>;

export function useLocations() {
  return useQuery({
    queryKey: ["locations"],
    queryFn: () => api.get<LocationRecord[]>("/locations"),
  });
}

export function useLocation(id: string) {
  return useQuery({
    queryKey: ["locations", id],
    queryFn: () => api.get<LocationRecord>(`/locations/${encodeURIComponent(id)}`),
  });
}

export function useWorkOrder(id: string) {
  return useQuery({
    queryKey: ["work-orders", id],
    queryFn: () => api.get<WorkOrderRecord>(`/work-orders/${encodeURIComponent(id)}`),
  });
}

export function useComments(workOrderId: string) {
  return useQuery({
    queryKey: ["work-orders", workOrderId, "comments"],
    queryFn: () => api.get<CommentRecord[]>(`/work-orders/${encodeURIComponent(workOrderId)}/comments`),
  });
}

// The signed-in user is part of the key, because "assigned to me" depends on it.
export function useWorkOrderList(params: ListParams) {
  const userId = useSession((s) => s.userId);
  return useQuery({
    queryKey: ["work-orders", "list", params, userId],
    queryFn: () => api.get<Page<WorkOrderRecord>>(withQuery("/work-orders", params)),
  });
}

// Work order changes also change location open counts.
export function invalidateWork(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["work-orders"] }),
    queryClient.invalidateQueries({ queryKey: ["locations"] }),
  ]);
}
