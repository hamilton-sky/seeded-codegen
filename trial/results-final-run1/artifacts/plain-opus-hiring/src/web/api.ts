import { QueryClient } from "@tanstack/react-query";
import { useIdentity } from "./stores.ts";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
  },
});

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Calls the API as the person named in the identity bar. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { userId, role } = useIdentity.getState();
  const headers: Record<string, string> = { accept: "application/json" };
  if (userId.trim()) headers["x-user-id"] = userId.trim();
  if (role) headers["x-user-role"] = role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}
