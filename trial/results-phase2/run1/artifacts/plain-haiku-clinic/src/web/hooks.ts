import { useQueries } from "@tanstack/react-query";
import { api, type Page } from "./api.ts";

export interface Option {
  id: string;
  label: string;
}

/** Loads the rows a resource's reference fields point at, keyed by field name, named by their display value. */
export function useRefOptions(refs: Record<string, string>): Record<string, Option[]> {
  const fields = Object.keys(refs);
  const results = useQueries({
    queries: fields.map((field) => ({
      queryKey: ["list", refs[field], "limit=100"],
      queryFn: () => api<Page>(`/${refs[field]}?limit=100`),
    })),
  });
  const out: Record<string, Option[]> = {};
  fields.forEach((field, i) => {
    out[field] = (results[i]?.data?.items ?? []).map((row) => ({
      id: row.id,
      label: String(row.fullName ?? row.id),
    }));
  });
  return out;
}
