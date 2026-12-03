import { useQuery } from "@tanstack/react-query";
import { api, type Page, type Row } from "./api";
import { displayOf, resources, type ResourceDef, type ResourcePath } from "./resources";

/** Every row of a resource, for naming references and filling reference dropdowns. */
export function useAll(path: ResourcePath, enabled = true) {
  return useQuery({
    queryKey: [path, "all"],
    enabled,
    queryFn: async (): Promise<Row[]> => {
      if (resources[path].paginated) {
        const page = await api<Page>("GET", `/${path}?limit=100000&offset=0`);
        return page.items;
      }
      return api<Row[]>("GET", `/${path}`);
    },
  });
}

export type Lookups = Partial<Record<ResourcePath, Map<string, string>>>;

/** Names of the rows a resource's reference fields point to. */
export function useLookups(def: ResourceDef, skip?: string) {
  const refs = def.fields.filter((f) => f.kind === "ref" && f.name !== skip);
  const courses = useAll("courses", refs.some((f) => f.ref === "courses"));
  const students = useAll("students", refs.some((f) => f.ref === "students"));
  const lookups: Lookups = {};
  const named = (path: ResourcePath, rows: Row[] | undefined) =>
    new Map((rows ?? []).map((r) => [r.id, displayOf(resources[path], r)]));
  lookups.courses = named("courses", courses.data);
  lookups.students = named("students", students.data);
  const loading =
    (refs.some((f) => f.ref === "courses") && courses.isPending) ||
    (refs.some((f) => f.ref === "students") && students.isPending);
  return { lookups, loading };
}

export function useRow(path: ResourcePath, id: string, enabled = true) {
  return useQuery({
    queryKey: [path, "one", id],
    enabled,
    queryFn: () => api<Row>("GET", `/${path}/${encodeURIComponent(id)}`),
  });
}
