import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request, type Paged, type Reading, type Van } from "./api";

export function useVans(fuel: string) {
  return useQuery({
    queryKey: ["vans", fuel],
    queryFn: () => request<Van[]>("GET", fuel ? `/vans?fuel=${encodeURIComponent(fuel)}` : "/vans"),
  });
}

export function useVan(id: string) {
  return useQuery({
    queryKey: ["van", id],
    queryFn: () => request<Van>("GET", `/vans/${id}`),
    enabled: id !== "",
  });
}

export function useVanReadings(id: string) {
  return useQuery({
    queryKey: ["vanReadings", id],
    queryFn: () => request<Reading[]>("GET", `/vans/${id}/readings`),
    enabled: id !== "",
  });
}

export function useReadings(query: string) {
  return useQuery({
    queryKey: ["readings", query],
    queryFn: () => request<Paged<Reading>>("GET", `/readings?${query}`),
  });
}

export function useReading(id: string) {
  return useQuery({
    queryKey: ["reading", id],
    queryFn: () => request<Reading>("GET", `/readings/${id}`),
    enabled: id !== "",
  });
}

/** Every change goes through here, so every cached read it may have made stale is refetched. */
export function useChange<TVars, TData>(run: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
