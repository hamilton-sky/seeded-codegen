import { QueryClient, useQuery } from "@tanstack/react-query";
import { useIdentity } from "./stores.ts";
import { RESOURCES, displayOf, type ResourcePath, type Row } from "./resources.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const { userId, role } = useIdentity.getState();
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (userId.trim()) headers["x-user-id"] = userId.trim();
  if (role) headers["x-user-role"] = role;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "The server could not be reached");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

export type Page = { items: Row[]; total: number };

/** Every row of a resource, for reference dropdowns and for naming references in tables. */
export function useAllRows(path: ResourcePath | undefined) {
  return useQuery({
    queryKey: [path, "all"],
    enabled: path !== undefined,
    queryFn: async () => {
      if (path === "claims") return (await api<Page>("GET", "/claims?limit=1000")).items;
      return api<Row[]>("GET", `/${path}`);
    },
  });
}

export function useRefNames(path: ResourcePath | undefined) {
  const q = useAllRows(path);
  const names = new Map<string, string>();
  if (path && q.data) for (const row of q.data) names.set(row.id, displayOf(RESOURCES[path], row));
  return { names, isLoading: q.isLoading && path !== undefined };
}
