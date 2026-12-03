import { QueryClient, useQuery } from "@tanstack/react-query";
import { api, type Page, type Row } from "./api";
import { displayOf, type ResourceDef, type ResourceKey } from "./resources";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
    mutations: { retry: false },
  },
});

export const keys = {
  all: (path: ResourceKey) => [path, "all"] as const,
  list: (path: ResourceKey, qs: string) => [path, "list", qs] as const,
  detail: (path: ResourceKey, id: string) => [path, "detail", id] as const,
  children: (path: ResourceKey, parentId: string) => [path, "children", parentId] as const,
};

export async function fetchAll(path: ResourceKey): Promise<Row[]> {
  if (path === "shipments") return (await api.get<Page>("/shipments?limit=100000")).items;
  return api.get<Row[]>(`/${path}`);
}

export function useLookup(path: ResourceKey, enabled: boolean) {
  return useQuery({ queryKey: keys.all(path), queryFn: () => fetchAll(path), enabled });
}

export type RefMaps = Record<ResourceKey, Map<string, string>>;

function toMap(path: ResourceKey, rows: Row[] | undefined): Map<string, string> {
  return new Map((rows ?? []).map((r) => [r.id, displayOf(path, r)]));
}

/** Display values of every resource the given one refers to. */
export function useRefMaps(res: ResourceDef, exclude?: string) {
  const needed = new Set(
    res.fields.filter((f) => f.kind === "ref" && f.ref && f.name !== exclude).map((f) => f.ref as ResourceKey),
  );
  const trucks = useLookup("trucks", needed.has("trucks"));
  const shipments = useLookup("shipments", needed.has("shipments"));
  const maps: RefMaps = {
    trucks: toMap("trucks", trucks.data),
    shipments: toMap("shipments", shipments.data),
    packages: new Map(),
  };
  const pending = (needed.has("trucks") && trucks.isPending) || (needed.has("shipments") && shipments.isPending);
  return { maps, pending, options: { trucks: trucks.data, shipments: shipments.data } };
}
