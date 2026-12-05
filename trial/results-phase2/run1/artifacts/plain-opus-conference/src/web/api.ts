import { QueryClient, queryOptions } from "@tanstack/react-query";
import type { Speaker } from "../shared/speakers.ts";
import type { Room } from "../shared/rooms.ts";
import type { Page, Session } from "../shared/sessions.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = undefined;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | undefined)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      staleTime: 5_000,
      refetchOnWindowFocus: true,
    },
  },
});

/** Every change can touch counts, clashes and lists elsewhere, so refresh everything that is cached. */
export function refreshAll() {
  return queryClient.invalidateQueries();
}

export const q = {
  speakers: () => queryOptions({ queryKey: ["speakers"], queryFn: () => api<Speaker[]>("GET", "/speakers") }),
  speaker: (id: string) => queryOptions({ queryKey: ["speakers", id], queryFn: () => api<Speaker>("GET", `/speakers/${id}`) }),
  speakerSessions: (id: string) =>
    queryOptions({ queryKey: ["speakers", id, "sessions"], queryFn: () => api<Session[]>("GET", `/speakers/${id}/sessions`) }),
  rooms: () => queryOptions({ queryKey: ["rooms"], queryFn: () => api<Room[]>("GET", "/rooms") }),
  room: (id: string) => queryOptions({ queryKey: ["rooms", id], queryFn: () => api<Room>("GET", `/rooms/${id}`) }),
  sessions: (params: string) =>
    queryOptions({
      queryKey: ["sessions", "list", params],
      queryFn: () => api<Page<Session>>("GET", `/sessions?${params}`),
      placeholderData: (prev) => prev,
    }),
  session: (id: string) => queryOptions({ queryKey: ["sessions", id], queryFn: () => api<Session>("GET", `/sessions/${id}`) }),
};
