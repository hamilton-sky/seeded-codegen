import { QueryClient, useQuery } from "@tanstack/react-query";
import { api, ApiError, type Row } from "./core";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

export const keys = {
  list: (path: string, qs = "") => ["list", path, qs] as const,
  one: (path: string, id: string) => ["one", path, id] as const,
  children: (dishId: string) => ["children", dishId] as const,
};

export function useList(path: string, qs = "") {
  return useQuery({
    queryKey: keys.list(path, qs),
    queryFn: () => api<Row[]>("GET", `/${path}${qs ? `?${qs}` : ""}`),
  });
}

export function useOne(path: string, id: string, enabled = true) {
  return useQuery({
    queryKey: keys.one(path, id),
    queryFn: () => api<Row>("GET", `/${path}/${encodeURIComponent(id)}`),
    enabled,
  });
}

export function useRefRows(path: string | undefined) {
  return useQuery({
    queryKey: keys.list(path ?? "none", ""),
    queryFn: () => api<Row[]>("GET", `/${path}`),
    enabled: !!path,
  });
}

/** id -> display value (the name) for a referenced resource. */
export function useNames(path: string | undefined): Map<string, string> {
  const q = useRefRows(path);
  const map = new Map<string, string>();
  for (const r of q.data ?? []) map.set(r.id, String(r.name ?? r.id));
  return map;
}

/** Costs and margins depend on every resource: refresh everything after a change. */
export function refreshAll(): Promise<void> {
  return queryClient.invalidateQueries();
}
