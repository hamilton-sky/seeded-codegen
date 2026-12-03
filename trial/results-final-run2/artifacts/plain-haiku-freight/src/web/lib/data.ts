/** Reads shared by the pages: whole collections for reference lists, and the reference lookups. */

import { useQueries } from "@tanstack/react-query";
import { request, type Row } from "./api";
import { displayOf, resourceByPath, type Lookups, type Resource } from "../resources";

export interface Option {
  value: string;
  text: string;
}

export interface RefData {
  options: Record<string, Option[]>;
  lookups: Lookups;
}

/** Every row of a collection (paged collections are read in one large page). */
export async function fetchAll(path: string): Promise<Row[]> {
  if (resourceByPath(path).paged) {
    const page = await request<{ items: Row[]; total: number }>("GET", `/${path}?limit=10000`);
    return page.items;
  }
  return request<Row[]>("GET", `/${path}`);
}

/** The rows of every resource this one refers to, as select options and as id -> display value lookups. */
export function useRefData(resource: Resource): RefData {
  const refPaths = [...new Set(resource.fields.flatMap((field) => (field.refTo ? [field.refTo] : [])))];
  const results = useQueries({
    queries: refPaths.map((path) => ({
      queryKey: [path, "all"],
      queryFn: () => fetchAll(path),
    })),
  });
  const options: Record<string, Option[]> = {};
  const lookups: Lookups = {};
  refPaths.forEach((path, index) => {
    const target = resourceByPath(path);
    const rows: Row[] = results[index]?.data ?? [];
    options[path] = rows.map((row) => ({ value: String(row.id), text: displayOf(target, row) }));
    lookups[path] = new Map(options[path].map((option): [string, string] => [option.value, option.text]));
  });
  return { options, lookups };
}
