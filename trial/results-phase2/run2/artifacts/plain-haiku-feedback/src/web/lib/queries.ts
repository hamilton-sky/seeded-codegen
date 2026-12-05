import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { Feedback, Page, Status, Topic } from "./types";

export function useTopics() {
  return useQuery({
    queryKey: ["topics"],
    queryFn: () => api<Topic[]>("GET", "/topics"),
  });
}

export function useTopic(id: string | undefined) {
  return useQuery({
    queryKey: ["topics", "one", id ?? "new"],
    queryFn: () => api<Topic>("GET", `/topics/${id}`),
    enabled: id !== undefined,
  });
}

export function useFeedbackList(qs: string) {
  return useQuery({
    queryKey: ["feedback", "list", qs],
    queryFn: () => api<Page<Feedback>>("GET", `/feedback?${qs}`),
    placeholderData: keepPreviousData,
  });
}

export function useFeedbackOne(id: string | undefined) {
  return useQuery({
    queryKey: ["feedback", "one", id ?? "new"],
    queryFn: () => api<Feedback>("GET", `/feedback/${id}`),
    enabled: id !== undefined,
  });
}

/** How many rows are in a state (all rows when no state is given). */
export function useFeedbackTotal(status?: Status) {
  return useQuery({
    queryKey: ["feedback", "count", status ?? "all"],
    queryFn: async () => {
      const suffix = status === undefined ? "" : `&status=${status}`;
      const page = await api<Page<Feedback>>("GET", `/feedback?limit=1${suffix}`);
      return page.total;
    },
  });
}

export function useLatestFeedback() {
  return useQuery({
    queryKey: ["feedback", "latest"],
    queryFn: () => api<Page<Feedback>>("GET", "/feedback?limit=5"),
  });
}

/** After any change, every cached view of feedback and topics is stale. */
export function invalidateAll(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["feedback"] });
  void qc.invalidateQueries({ queryKey: ["topics"] });
}
