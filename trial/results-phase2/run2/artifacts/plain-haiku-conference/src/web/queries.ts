import { api } from "./api.ts";
import type { Page, Room, Session, Speaker } from "../shared/types.ts";

// Shared query definitions, so pages that need the same list share its cache entry.
export const roomsQuery = {
  queryKey: ["rooms", "list"],
  queryFn: () => api<Page<Room>>("GET", "/rooms"),
};

export const speakersQuery = {
  queryKey: ["speakers", "list"],
  queryFn: () => api<Page<Speaker>>("GET", "/speakers"),
};

export const allSessionsQuery = {
  queryKey: ["sessions", "all"],
  queryFn: () => api<Page<Session>>("GET", "/sessions?limit=500"),
};
