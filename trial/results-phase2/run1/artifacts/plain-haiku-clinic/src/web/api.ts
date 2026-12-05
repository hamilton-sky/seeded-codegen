import { QueryClient } from "@tanstack/react-query";

export interface Row {
  id: string;
  [field: string]: unknown;
}

export interface Page {
  items: Row[];
  total: number;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Calls the API at the server root. Sends who is signed in, from localStorage, on every request. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const userId = localStorage.getItem("codegen-user-id");
  const role = localStorage.getItem("codegen-user-role");
  if (userId) {
    headers["x-user-id"] = userId;
    if (role) headers["x-user-role"] = role;
  }
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = (data as { error?: string }).error;
    throw new ApiError(res.status, error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
