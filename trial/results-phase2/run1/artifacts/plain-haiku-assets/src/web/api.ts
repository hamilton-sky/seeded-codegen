import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The signed-in user, as the browser keeps it. Nobody is signed in until someone signs in. */
export function sessionHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const id = localStorage.getItem("codegen-user-id");
  if (id) {
    headers["x-user-id"] = id;
    const role = localStorage.getItem("codegen-user-role");
    if (role) headers["x-user-role"] = role;
  }
  return headers;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...sessionHeaders() };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as { error?: unknown }).error;
    throw new ApiError(res.status, typeof message === "string" ? message : `request failed (${res.status})`);
  }
  return data as T;
}

export type Row = Record<string, unknown>;

export function text(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
