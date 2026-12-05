import { useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { api } from "./api.ts";
import type { Location } from "../../shared/locations.ts";
import type { WorkOrder } from "../../shared/workOrders.ts";
import type { Comment } from "../../shared/comments.ts";

export type Page<T> = { items: T[]; total: number };

export const keys = {
  locations: ["locations"] as const,
  location: (id: string) => ["locations", id] as const,
  workOrders: ["work-orders"] as const,
  workOrderList: (qs: string) => ["work-orders", "list", qs] as const,
  workOrder: (id: string) => ["work-orders", id] as const,
  workOrderComments: (id: string) => ["work-orders", id, "comments"] as const,
  comments: ["comments"] as const,
  comment: (id: string) => ["comments", id] as const,
};

export const useLocations = () => useQuery({ queryKey: keys.locations, queryFn: () => api<Location[]>("GET", "/locations") });
export const useLocationRow = (id: string) => useQuery({ enabled: !!id, queryKey: keys.location(id), queryFn: () => api<Location>("GET", `/locations/${encodeURIComponent(id)}`) });
export const useWorkOrderList = (qs: string) =>
  useQuery({ queryKey: keys.workOrderList(qs), queryFn: () => api<Page<WorkOrder>>("GET", `/work-orders?${qs}`), placeholderData: (prev) => prev });
export const useAllWorkOrders = () => useWorkOrderList("limit=1000");
export const useWorkOrder = (id: string) => useQuery({ enabled: !!id, queryKey: keys.workOrder(id), queryFn: () => api<WorkOrder>("GET", `/work-orders/${encodeURIComponent(id)}`) });
export const useWorkOrderComments = (id: string) =>
  useQuery({ queryKey: keys.workOrderComments(id), queryFn: () => api<Comment[]>("GET", `/work-orders/${encodeURIComponent(id)}/comments`) });
export const useComments = () => useQuery({ queryKey: keys.comments, queryFn: () => api<Comment[]>("GET", "/comments") });
export const useComment = (id: string) => useQuery({ queryKey: keys.comment(id), queryFn: () => api<Comment>("GET", `/comments/${encodeURIComponent(id)}`) });

/** A small store of form drafts, so a half-done form survives moving around the app. */
export function createDraftStore<T extends Record<string, string>>() {
  return create<{ drafts: Record<string, T>; put: (key: string, value: T) => void; clear: (key: string) => void }>((set) => ({
    drafts: {},
    put: (key, value) => set((s) => ({ drafts: { ...s.drafts, [key]: value } })),
    clear: (key) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[key];
        return { drafts: next };
      }),
  }));
}

export function fmtTime(iso: string | null | undefined): string {
  return iso ?? "";
}
