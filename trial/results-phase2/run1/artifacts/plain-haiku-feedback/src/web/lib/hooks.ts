import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { enc, request } from "./api";
import type { Feedback, FeedbackPage, HomeData, Topic } from "./types";

export function useTopics() {
  return useQuery({
    queryKey: ["topics"],
    queryFn: () => request<Topic[]>("GET", "/topics"),
  });
}

export function useTopic(id: string, enabled = true) {
  return useQuery({
    queryKey: ["topic", id],
    queryFn: () => request<Topic>("GET", `/topics/${enc(id)}`),
    enabled,
  });
}

export function useTopicFeedback(id: string) {
  return useQuery({
    queryKey: ["topic", id, "feedback"],
    queryFn: () => request<Feedback[]>("GET", `/topics/${enc(id)}/feedback`),
  });
}

export function useFeedbackItem(id: string, enabled = true) {
  return useQuery({
    queryKey: ["feedback", "item", id],
    queryFn: () => request<Feedback>("GET", `/feedback/${enc(id)}`),
    enabled,
  });
}

export function useFeedbackPage(query: string) {
  return useQuery({
    queryKey: ["feedback", "list", query],
    queryFn: () => request<FeedbackPage>("GET", `/feedback?${query}`),
  });
}

export function useHome() {
  return useQuery({
    queryKey: ["home"],
    queryFn: async (): Promise<HomeData> => {
      const [all, fresh, triaged, closed, topics, latest] = await Promise.all([
        request<FeedbackPage>("GET", "/feedback?limit=1"),
        request<FeedbackPage>("GET", "/feedback?status=new&limit=1"),
        request<FeedbackPage>("GET", "/feedback?status=triaged&limit=1"),
        request<FeedbackPage>("GET", "/feedback?status=closed&limit=1"),
        request<Topic[]>("GET", "/topics"),
        request<FeedbackPage>("GET", "/feedback?limit=5"),
      ]);
      return {
        total: all.total,
        states: { new: fresh.total, triaged: triaged.total, closed: closed.total },
        topics,
        latest: latest.items,
      };
    },
  });
}

/** After any change, refetch every read that the change may have made stale. */
export function useInvalidateAll(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all(
      ["feedback", "topics", "topic", "home"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
  }, [queryClient]);
}
