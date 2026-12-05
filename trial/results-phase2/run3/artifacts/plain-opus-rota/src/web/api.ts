import { QueryClient, useQuery } from "@tanstack/react-query";
import type { Shift } from "../shared/shifts.ts";
import type { Signup } from "../shared/signups.ts";
import type { Volunteer } from "../shared/volunteers.ts";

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
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...authHeaders() },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : res.statusText;
    throw new ApiError(res.status, msg || `Request failed (${res.status})`);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 3000, refetchOnWindowFocus: false } },
});

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const keys = {
  volunteers: ["volunteers"] as const,
  volunteer: (id: string) => ["volunteers", "one", id] as const,
  volunteerSignups: (id: string) => ["signups", "byVolunteer", id] as const,
  shifts: (qs = "") => ["shifts", "list", qs] as const,
  shift: (id: string) => ["shifts", "one", id] as const,
  shiftSignups: (id: string) => ["signups", "byShift", id] as const,
  signups: (qs = "") => ["signups", "list", qs] as const,
  signup: (id: string) => ["signups", "one", id] as const,
};

export function useVolunteers() {
  return useQuery({ queryKey: keys.volunteers, queryFn: () => api<Volunteer[]>("GET", "/volunteers") });
}
export function useShifts(qs = "") {
  return useQuery({ queryKey: keys.shifts(qs), queryFn: () => api<Shift[]>("GET", `/shifts${qs ? `?${qs}` : ""}`) });
}
export function useSignups(qs = "") {
  return useQuery({ queryKey: keys.signups(qs), queryFn: () => api<Signup[]>("GET", `/signups${qs ? `?${qs}` : ""}`) });
}

/** After any change, everything derived from sign-ups may be stale: counts, spots and lists. */
export function invalidateAll() {
  return queryClient.invalidateQueries();
}
