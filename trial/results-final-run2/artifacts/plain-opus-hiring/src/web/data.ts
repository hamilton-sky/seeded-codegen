import { useQueries } from "@tanstack/react-query";
import { api } from "./api.ts";
import type { Page } from "../shared/applications.ts";
import { displayValue, resource, type ResourceDef, type Row } from "./resources.ts";

/** Every row of a resource, for reference cells and dropdowns. */
export async function fetchAll(path: string): Promise<Row[]> {
  if (resource(path)?.paginated) {
    const page = await api<Page<Row>>("GET", `/${path}?limit=100000&offset=0`);
    return page.items;
  }
  return api<Row[]>("GET", `/${path}`);
}

export type Lookups = {
  ready: boolean;
  rows: (path: string) => Row[];
  name: (path: string, id: string) => string;
};

/** Loads the rows of every resource in `paths`, to show references by their display value. */
export function useLookups(paths: string[]): Lookups {
  const unique = [...new Set(paths)];
  const results = useQueries({
    queries: unique.map((path) => ({ queryKey: [path, "all"], queryFn: () => fetchAll(path) })),
  });
  const byPath = new Map<string, Row[]>();
  unique.forEach((p, i) => byPath.set(p, results[i]?.data ?? []));
  return {
    ready: results.every((r) => !r.isPending),
    rows: (path) => byPath.get(path) ?? [],
    name: (path, id) => {
      const def = resource(path);
      const row = byPath.get(path)?.find((r) => r.id === id);
      return displayValue(def, row, id);
    },
  };
}

export function refPaths(def: ResourceDef, omit?: string): string[] {
  return def.fields.filter((f) => f.kind === "ref" && f.ref && f.name !== omit).map((f) => f.ref!);
}
