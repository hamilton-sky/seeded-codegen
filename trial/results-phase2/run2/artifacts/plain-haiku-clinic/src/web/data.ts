import { useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import type { NameOf } from "./common.ts";
import type { Page, ResourcePath, Row } from "./resources.ts";

export interface RefLists {
  practitioners: Row[];
  patients: Row[];
}

// The practitioners and patients a reference points at: their options, and their names in cells.
export function useRefs(): { lists: RefLists; nameOf: NameOf } {
  const practitioners = useQuery({
    queryKey: ["ref", "practitioners"],
    queryFn: () => api<Page>("GET", "/practitioners?limit=500"),
  });
  const patients = useQuery({
    queryKey: ["ref", "patients"],
    queryFn: () => api<Page>("GET", "/patients?limit=500"),
  });
  const lists: RefLists = {
    practitioners: practitioners.data?.items ?? [],
    patients: patients.data?.items ?? [],
  };
  const nameOf: NameOf = (path, id) => {
    const row = lists[path].find((r) => r.id === id);
    return row ? String(row.fullName) : undefined;
  };
  return { lists, nameOf };
}

export function useOne(path: ResourcePath, id: string) {
  return useQuery({
    queryKey: [path, "one", id],
    queryFn: () => api<Row>("GET", `/${path}/${id}`),
    enabled: id !== "",
  });
}
