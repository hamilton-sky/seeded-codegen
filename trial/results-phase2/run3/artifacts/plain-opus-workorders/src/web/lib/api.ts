import { QueryClient } from "@tanstack/react-query";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const id = localStorage.getItem(USER_KEY);
  const role = localStorage.getItem(ROLE_KEY);
  if (id) {
    headers["x-user-id"] = id;
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = data && typeof data === "object" ? (data as { error?: unknown }).error : undefined;
    throw new ApiError(res.status, typeof err === "string" ? err : `Request failed (${res.status})`);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 2_000,
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1,
    },
  },
});

/** Turns a field name into its label: `dueBy` → `Due by`. */
export function labelOf(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function parseWhole(s: string): number | string | undefined {
  const t = s.trim();
  if (t === "") return undefined;
  return /^[-+]?\d+$/.test(t) ? Number(t) : s;
}
