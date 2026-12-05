import { QueryClient, useQuery } from "@tanstack/react-query";
import { create } from "zustand";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 } },
});

const USER_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

interface SessionState {
  userId: string | null;
  role: string | null;
  signIn: (userId: string | null, role: string | null) => void;
}

export const useSession = create<SessionState>((set) => ({
  userId: read(USER_KEY),
  role: read(ROLE_KEY),
  signIn: (userId, role) => {
    if (userId) localStorage.setItem(USER_KEY, userId);
    else localStorage.removeItem(USER_KEY);
    if (userId && role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
    set({ userId, role: userId ? role : null });
    queryClient.invalidateQueries();
  },
}));

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  const userId = read(USER_KEY);
  const role = read(ROLE_KEY);
  if (userId) {
    headers["x-user-id"] = userId;
    if (role) headers["x-user-role"] = role;
  }
  if (body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Every row of a resource, for reference names and dropdowns. */
export function useAllRows(path: string, enabled = true) {
  return useQuery({
    queryKey: [path, "all"],
    enabled,
    queryFn: async () => {
      if (path === "proposals") {
        const page = await api<{ items: Record<string, unknown>[] }>("GET", "/proposals?limit=1000");
        return page.items;
      }
      return api<Record<string, unknown>[]>("GET", `/${path}`);
    },
  });
}
