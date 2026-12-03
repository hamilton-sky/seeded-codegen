import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { displayOf, RESOURCES, type ResourceDef, type ResourceKey, type Row } from "./resources";

export const PAGE_SIZE = 15;

export interface RowsPage {
  items: Row[];
  total: number;
}

/** A list, with the filters from the URL and, for paginated lists, the page. */
export function useRows(res: ResourceDef, params: URLSearchParams, page: number) {
  const qs = new URLSearchParams();
  for (const field of res.fields) {
    if (field.filter) {
      const value = params.get(field.name);
      if (value) {
        qs.set(field.name, value);
      }
    }
  }
  if (res.paginated) {
    qs.set("limit", String(PAGE_SIZE));
    qs.set("offset", String((page - 1) * PAGE_SIZE));
  }
  const query = qs.toString();
  return useQuery({
    queryKey: [res.path, "list", query],
    queryFn: async (): Promise<RowsPage> => {
      const url = `/${res.path}${query ? `?${query}` : ""}`;
      if (res.paginated) {
        return api<RowsPage>("GET", url);
      }
      const items = await api<Row[]>("GET", url);
      return { items, total: items.length };
    },
  });
}

export function useRow(res: ResourceDef, id: string) {
  return useQuery({
    queryKey: [res.path, "one", id],
    queryFn: () => api<Row>("GET", `/${res.path}/${id}`),
    enabled: id !== "",
  });
}

export function useChildRows(parent: ResourceDef, id: string, childPath: ResourceKey) {
  return useQuery({
    queryKey: [parent.path, "child", id, childPath],
    queryFn: () => api<Row[]>("GET", `/${parent.path}/${id}/${childPath}`),
    enabled: id !== "",
  });
}

async function fetchAll(key: ResourceKey): Promise<Row[]> {
  const res = RESOURCES[key];
  if (res.paginated) {
    const page = await api<RowsPage>("GET", `/${key}?limit=100000`);
    return page.items;
  }
  return api<Row[]>("GET", `/${key}`);
}

/** Every trucks, shipments and packages row, for reference names and reference dropdowns. */
export function useCatalog() {
  const trucks = useQuery({ queryKey: ["trucks", "all"], queryFn: () => fetchAll("trucks") });
  const shipments = useQuery({ queryKey: ["shipments", "all"], queryFn: () => fetchAll("shipments") });
  const packages = useQuery({ queryKey: ["packages", "all"], queryFn: () => fetchAll("packages") });
  const rows: Record<ResourceKey, Row[]> = {
    trucks: trucks.data ?? [],
    shipments: shipments.data ?? [],
    packages: packages.data ?? [],
  };
  const pending = trucks.isPending || shipments.isPending || packages.isPending;
  const names = new Map<string, string>();
  for (const key of Object.keys(rows) as ResourceKey[]) {
    for (const row of rows[key]) {
      names.set(`${key}/${row.id}`, displayOf(RESOURCES[key], row));
    }
  }
  const nameOf = (key: ResourceKey, id: string): string => names.get(`${key}/${id}`) ?? id;
  return { rows, pending, nameOf };
}
