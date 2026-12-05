import { useQueries } from "@tanstack/react-query";
import { api } from "./api.ts";
import { RESOURCES, type ResourceDef, type ResourcePath } from "./resources.ts";

/** A row as the API returns it. */
export type Row = { id: string; [key: string]: any };

export interface Page<T> {
  items: T[];
  total: number;
}

/** Every row of a resource, for reading names. Applications come a page at a time, so ask for the largest page. */
export async function fetchAll(path: ResourcePath): Promise<Row[]> {
  if (path === "proposals") return (await api<Page<Row>>("GET", "proposals?limit=100")).items;
  return api<Row[]>("GET", path);
}

export function displayName(def: ResourceDef, row: Row): string {
  const value = def.display ? row[def.display] : undefined;
  return value ? String(value) : row.id;
}

/** Names of the rows each referenced resource holds, keyed by resource path, then by id. */
export function useRefNames(paths: ResourcePath[]): Record<string, Map<string, string>> {
  const unique = [...new Set(paths)];
  const results = useQueries({
    queries: unique.map((path) => ({ queryKey: ["all", path], queryFn: () => fetchAll(path) })),
  });
  const names: Record<string, Map<string, string>> = {};
  unique.forEach((path, i) => {
    const map = new Map<string, string>();
    for (const row of (results[i].data as Row[] | undefined) ?? []) {
      map.set(row.id, displayName(RESOURCES[path], row));
    }
    names[path] = map;
  });
  return names;
}

/** The text a value shows as, in a table cell or on a detail page. */
export function valueText(field: { kind: string; ref?: ResourcePath }, value: unknown, names: Record<string, Map<string, string>>): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field.kind === "reference" && field.ref) return names[field.ref]?.get(String(value)) ?? String(value);
  return String(value);
}
