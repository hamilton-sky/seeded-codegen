import { useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import { api } from "./api.ts";
import type { Location } from "../../shared/locations.ts";
import type { Page, WorkOrder } from "../../shared/workOrders.ts";
import type { Comment } from "../../shared/comments.ts";

export const keys = {
  locations: ["locations"] as const,
  location: (id: string) => ["locations", id] as const,
  workOrders: ["work-orders"] as const,
  workOrderList: (qs: string) => ["work-orders", "list", qs] as const,
  workOrder: (id: string) => ["work-orders", "one", id] as const,
  workOrderComments: (id: string) => ["comments", "of", id] as const,
  comments: ["comments"] as const,
  comment: (id: string) => ["comments", "one", id] as const,
};

export const useLocations = () => useQuery({ queryKey: keys.locations, queryFn: () => api<Location[]>("GET", "/locations") });
export const useLocationRow = (id: string) =>
  useQuery({ queryKey: keys.location(id), queryFn: () => api<Location>("GET", `/locations/${encodeURIComponent(id)}`), enabled: id !== "" });

export const useWorkOrders = (qs: string) =>
  useQuery({ queryKey: keys.workOrderList(qs), queryFn: () => api<Page<WorkOrder>>("GET", `/work-orders?${qs}`) });
export const useWorkOrder = (id: string) =>
  useQuery({ queryKey: keys.workOrder(id), queryFn: () => api<WorkOrder>("GET", `/work-orders/${encodeURIComponent(id)}`), enabled: id !== "" });
export const useWorkOrderComments = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.workOrderComments(id),
    queryFn: () => api<Comment[]>("GET", `/work-orders/${encodeURIComponent(id)}/comments`),
    enabled,
  });

export const useComments = () => useQuery({ queryKey: keys.comments, queryFn: () => api<Comment[]>("GET", "/comments") });
export const useComment = (id: string) =>
  useQuery({ queryKey: keys.comment(id), queryFn: () => api<Comment>("GET", `/comments/${encodeURIComponent(id)}`) });

/** Runs a zod schema and returns the first message per field, or the parsed data. */
export function check<S extends z.ZodType>(schema: S, value: unknown): { data?: z.infer<S>; errors: Record<string, string> } {
  const r = schema.safeParse(value);
  if (r.success) return { data: r.data, errors: {} };
  const errors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const k = String(issue.path[0] ?? "_form");
    if (!errors[k]) errors[k] = issue.message;
  }
  return { errors };
}
