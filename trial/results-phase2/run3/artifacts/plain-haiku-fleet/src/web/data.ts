import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  qs,
  sendCsv,
  type Reading,
  type ReadingInput,
  type ReadingPage,
  type Van,
  type VanInput,
} from "./api";

// Server state: every read and change goes through these hooks and the one QueryClient.

export function useVans(fuel?: string) {
  return useQuery({
    queryKey: ["vans", "list", fuel ?? ""],
    queryFn: () => api<Van[]>("GET", `/vans${qs({ fuel })}`),
  });
}

export function useVan(id: string) {
  return useQuery({
    queryKey: ["vans", "detail", id],
    queryFn: () => api<Van>("GET", `/vans/${encodeURIComponent(id)}`),
  });
}

export function useVanReadings(id: string) {
  return useQuery({
    queryKey: ["vans", "readings", id],
    queryFn: () => api<Reading[]>("GET", `/vans/${encodeURIComponent(id)}/readings`),
  });
}

export function useReadings(params: Record<string, string | undefined>) {
  return useQuery({
    queryKey: ["readings", "list", params],
    queryFn: () => api<ReadingPage>("GET", `/readings${qs(params)}`),
  });
}

export function useReading(id: string) {
  return useQuery({
    queryKey: ["readings", "detail", id],
    queryFn: () => api<Reading>("GET", `/readings/${encodeURIComponent(id)}`),
  });
}

function useRefreshAll(): () => void {
  const client = useQueryClient();
  // A van's totals and a reading's van label both change with either resource.
  return () => {
    void client.invalidateQueries({ queryKey: ["vans"] });
    void client.invalidateQueries({ queryKey: ["readings"] });
  };
}

export function useSaveVan(id: string | undefined) {
  const refresh = useRefreshAll();
  return useMutation<Van, Error, VanInput>({
    mutationFn: (input) =>
      id === undefined
        ? api<Van>("POST", "/vans", input)
        : api<Van>("PATCH", `/vans/${encodeURIComponent(id)}`, input),
    onSuccess: () => refresh(),
  });
}

export function useDeleteVan() {
  const refresh = useRefreshAll();
  return useMutation<void, Error, string>({
    mutationFn: (id) => api<void>("DELETE", `/vans/${encodeURIComponent(id)}`),
    onSuccess: () => refresh(),
  });
}

export function useSaveReading(id: string | undefined) {
  const refresh = useRefreshAll();
  return useMutation<Reading, Error, ReadingInput>({
    mutationFn: (input) =>
      id === undefined
        ? api<Reading>("POST", "/readings", input)
        : api<Reading>("PATCH", `/readings/${encodeURIComponent(id)}`, input),
    onSuccess: () => refresh(),
  });
}

export function useDeleteReading() {
  const refresh = useRefreshAll();
  return useMutation<void, Error, string>({
    mutationFn: (id) => api<void>("DELETE", `/readings/${encodeURIComponent(id)}`),
    onSuccess: () => refresh(),
  });
}

export function useImportReadings() {
  const refresh = useRefreshAll();
  return useMutation<{ imported: number }, Error, string>({
    mutationFn: (text) => sendCsv<{ imported: number }>("/readings/import", text),
    onSuccess: () => refresh(),
  });
}
