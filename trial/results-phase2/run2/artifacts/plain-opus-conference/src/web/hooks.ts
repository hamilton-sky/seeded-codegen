import { useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import type { Room } from "../shared/rooms.ts";
import type { Speaker } from "../shared/speakers.ts";
import type { Page, Session } from "../shared/sessions.ts";

export const useRooms = () => useQuery({ queryKey: ["rooms", "list"], queryFn: () => api<Room[]>("GET", "/rooms") });
export const useRoom = (id: string) =>
  useQuery({ queryKey: ["rooms", id], queryFn: () => api<Room>("GET", `/rooms/${encodeURIComponent(id)}`), enabled: id !== "" });

export const useSpeakers = () =>
  useQuery({ queryKey: ["speakers", "list"], queryFn: () => api<Speaker[]>("GET", "/speakers") });
export const useSpeaker = (id: string) =>
  useQuery({ queryKey: ["speakers", id], queryFn: () => api<Speaker>("GET", `/speakers/${encodeURIComponent(id)}`), enabled: id !== "" });
export const useSpeakerSessions = (id: string) =>
  useQuery({
    queryKey: ["sessions", "of-speaker", id],
    queryFn: () => api<Session[]>("GET", `/speakers/${encodeURIComponent(id)}/sessions`),
  });

export const useSession = (id: string) =>
  useQuery({
    queryKey: ["sessions", id],
    queryFn: () => api<Session>("GET", `/sessions/${encodeURIComponent(id)}`),
    enabled: id !== "",
  });
export const useSessionPage = (query: string) =>
  useQuery({
    queryKey: ["sessions", "list", query],
    queryFn: () => api<Page<Session>>("GET", `/sessions?${query}`),
    placeholderData: (previous) => previous,
  });

/** Formats a UTC ISO time for people, in their own zone. */
export function friendlyTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
