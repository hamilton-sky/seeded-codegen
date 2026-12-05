import { QueryClient, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import type { Shift } from "../shared/shift.ts";
import type { Signup } from "../shared/signup.ts";
import type { Volunteer } from "../shared/volunteer.ts";

/** Every read from and change to the API goes through this one cache. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export class ApiError extends Error {}

const USER_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";

/** Who the UI acts as, kept in the browser. Nobody until someone signs in. */
export const useSession = create<{
  userId: string;
  coordinator: boolean;
  save: (userId: string, coordinator: boolean) => void;
}>()((set) => ({
  userId: localStorage.getItem(USER_KEY) ?? "",
  coordinator: localStorage.getItem(ROLE_KEY) === "coordinator",
  save: (userId, coordinator) => {
    const id = userId.trim();
    if (id) localStorage.setItem(USER_KEY, id);
    else localStorage.removeItem(USER_KEY);
    const isCoord = id !== "" && coordinator;
    if (isCoord) localStorage.setItem(ROLE_KEY, "coordinator");
    else localStorage.removeItem(ROLE_KEY);
    set({ userId: id, coordinator: isCoord });
  },
}));

function sessionHeaders(): Record<string, string> {
  const userId = localStorage.getItem(USER_KEY);
  if (!userId) return {};
  const headers: Record<string, string> = { "x-user-id": userId };
  const role = localStorage.getItem(ROLE_KEY);
  if (role) headers["x-user-role"] = role;
  return headers;
}

export async function api<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...sessionHeaders() };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (!res.ok) {
    throw new ApiError(typeof data.error === "string" ? data.error : `request failed (${res.status})`);
  }
  return data as T;
}

export function useVolunteers() {
  return useQuery({ queryKey: ["volunteers"], queryFn: () => api<Volunteer[]>("GET", "/volunteers") });
}

export function useVolunteer(id: string) {
  return useQuery({
    queryKey: ["volunteer", id],
    queryFn: () => api<Volunteer>("GET", `/volunteers/${id}`),
    enabled: id !== "",
  });
}

export function useVolunteerSignups(id: string) {
  return useQuery({
    queryKey: ["volunteer", id, "signups"],
    queryFn: () => api<Signup[]>("GET", `/volunteers/${id}/signups`),
    enabled: id !== "",
  });
}

/** `search` is a query string such as `?status=open`, or "" for every shift. */
export function useShifts(search: string) {
  return useQuery({ queryKey: ["shifts", search], queryFn: () => api<Shift[]>("GET", `/shifts${search}`) });
}

export function useShift(id: string) {
  return useQuery({
    queryKey: ["shift", id],
    queryFn: () => api<Shift>("GET", `/shifts/${id}`),
    enabled: id !== "",
  });
}

export function useShiftSignups(id: string) {
  return useQuery({
    queryKey: ["shift", id, "signups"],
    queryFn: () => api<Signup[]>("GET", `/shifts/${id}/signups`),
    enabled: id !== "",
  });
}

export function useSignups(search: string) {
  return useQuery({ queryKey: ["signups", search], queryFn: () => api<Signup[]>("GET", `/signups${search}`) });
}

export function useSignup(id: string) {
  return useQuery({
    queryKey: ["signup", id],
    queryFn: () => api<Signup>("GET", `/signups/${id}`),
    enabled: id !== "",
  });
}

/** Refetches every query a change may have made stale. The app is small, so this is simply all of them. */
export function refreshAll() {
  return queryClient.invalidateQueries();
}
