import { useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import type { Lookups, Row } from "./resources.ts";

export function useCollection(path: string, query = "") {
  return useQuery({
    queryKey: [path, query],
    queryFn: () => api<Row[]>("GET", `/${path}${query}`),
  });
}

export function useRow(path: string, id: string, enabled = true) {
  return useQuery({
    queryKey: [path, "row", id],
    queryFn: () => api<Row>("GET", `/${path}/${id}`),
    enabled,
  });
}

// Shifts and volunteers, for reference cells, dropdowns and filters.
export function useLookups(): Lookups {
  const shifts = useCollection("shifts");
  const volunteers = useCollection("volunteers");
  return { shifts: shifts.data ?? [], volunteers: volunteers.data ?? [] };
}
