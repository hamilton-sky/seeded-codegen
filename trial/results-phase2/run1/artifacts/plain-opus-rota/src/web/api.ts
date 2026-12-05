import { QueryClient } from "@tanstack/react-query";
import type { Shift } from "../shared/shifts.ts";
import type { Signup } from "../shared/signups.ts";
import type { Volunteer } from "../shared/volunteers.ts";

export type { Shift, Signup, Volunteer };

export const USER_KEY = "codegen-user-id";
export const ROLE_KEY = "codegen-user-role";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function authHeaders(): Record<string, string> {
  const user = localStorage.getItem(USER_KEY);
  if (!user) return {};
  const role = localStorage.getItem(ROLE_KEY);
  return role ? { "x-user-id": user, "x-user-role": role } : { "x-user-id": user };
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...authHeaders() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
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
      data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5_000, refetchOnWindowFocus: false },
  },
});

export const keys = {
  volunteers: ["volunteers"] as const,
  shifts: ["shifts"] as const,
  signups: ["signups"] as const,
};

/** Every list and row may have changed after a write: sign-ups move counts on shifts and volunteers. */
export function invalidateAll() {
  return queryClient.invalidateQueries();
}

/** Optimistically removes a deleted row from every cached list under `key`. */
export function dropFromLists(key: readonly string[], id: string) {
  queryClient.setQueriesData({ queryKey: key }, (old: unknown) =>
    Array.isArray(old) ? old.filter((row: { id?: string }) => row.id !== id) : old,
  );
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
