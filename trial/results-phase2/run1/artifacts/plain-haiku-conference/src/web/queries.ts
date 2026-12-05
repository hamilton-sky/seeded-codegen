import { queryOptions } from "@tanstack/react-query";
import { api } from "./api.ts";

export type Speaker = {
  id: string;
  fullName: string;
  email: string;
  bio: string | null;
  website: string | null;
  sessionCount: number;
};

export type Room = { id: string; name: string; capacity: number };

export type Session = {
  id: string;
  title: string;
  abstract: string | null;
  roomId: string;
  startsAt: string;
  endsAt: string;
  level: string;
  tracks: string[];
  speakerIds: string[];
  status: "draft" | "published" | "cancelled";
};

export type Page<T> = { items: T[]; total: number };

/** Every list page here asks for up to 500 rows, to fill the pickers in the forms and filters. */
export const ALL = "limit=500";

export function listOptions<T>(path: string, query = "") {
  return queryOptions({
    queryKey: [path, "list", query],
    queryFn: () => api<Page<T>>("GET", `/${path}${query ? `?${query}` : ""}`),
  });
}

export function itemOptions<T>(path: string, id: string) {
  return queryOptions({
    queryKey: [path, "item", id],
    queryFn: () => api<T>("GET", `/${path}/${id}`),
  });
}

export const speakerSessionsOptions = (id: string) =>
  queryOptions({
    queryKey: ["speakers", "sessions", id],
    queryFn: () => api<Page<Session>>("GET", `/speakers/${id}/sessions`),
  });
