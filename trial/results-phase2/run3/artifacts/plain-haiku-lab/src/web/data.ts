import { useQuery } from "@tanstack/react-query";
import { api, type Handling, type Page, type Sample } from "./api";

// Every read goes through the shared QueryClient; keys share the resource prefix so a change
// can invalidate everything about a resource at once.

export function useSampleList(query: string) {
  return useQuery({
    queryKey: ["samples", "list", query],
    queryFn: () => api<Page<Sample>>("GET", `/samples?${query}`),
  });
}

export function useSample(id: string) {
  return useQuery({
    queryKey: ["samples", "one", id],
    queryFn: () => api<Sample>("GET", `/samples/${encodeURIComponent(id)}`),
  });
}

export function useSampleLog(id: string) {
  return useQuery({
    queryKey: ["samples", "one", id, "log"],
    queryFn: () => api<Handling[]>("GET", `/samples/${encodeURIComponent(id)}/handlings`),
  });
}

/** Every sample (archived too), for reference dropdowns and sample numbers. */
export function useSampleOptions() {
  return useQuery({
    queryKey: ["samples", "options"],
    queryFn: () => api<Page<Sample>>("GET", "/samples?archived=include&limit=200"),
  });
}

export function useHandlingList(query: string) {
  return useQuery({
    queryKey: ["handlings", "list", query],
    queryFn: () => api<Page<Handling>>("GET", `/handlings?${query}`),
  });
}

export function useHandling(id: string) {
  return useQuery({
    queryKey: ["handlings", "one", id],
    queryFn: () => api<Handling>("GET", `/handlings/${encodeURIComponent(id)}`),
  });
}
