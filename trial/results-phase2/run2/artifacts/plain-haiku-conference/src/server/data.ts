import type { Db } from "../db/client.ts";
import type { rooms, sessions, speakers } from "../db/schema.ts";
import type { Page, Room, Session, Speaker } from "../shared/types.ts";
import { badRequest } from "./errors.ts";

export type SessionRow = typeof sessions.$inferSelect;
export type SpeakerRow = typeof speakers.$inferSelect;
export type RoomRow = typeof rooms.$inferSelect;

// Times leave the server in UTC, written with a trailing Z and no milliseconds.
export function iso(date: Date): string {
  return date.toISOString().replace(".000Z", "Z");
}

export function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    title: row.title,
    abstract: row.abstract,
    roomId: row.roomId,
    startsAt: iso(row.startsAt),
    endsAt: iso(row.endsAt),
    level: row.level,
    tracks: row.tracks,
    speakerIds: row.speakerIds,
    status: row.status,
  };
}

export function toSpeaker(row: SpeakerRow, allSessions: SessionRow[]): Speaker {
  const sessionCount = allSessions.filter(
    (s) => s.status !== "cancelled" && s.speakerIds.includes(row.id),
  ).length;
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    bio: row.bio,
    website: row.website,
    sessionCount,
  };
}

export function toRoom(row: RoomRow): Room {
  return { id: row.id, name: row.name, capacity: row.capacity };
}

export async function loadSessions(db: Db): Promise<SessionRow[]> {
  return db.select().from(sessions);
}

// An optional text field: blank means "no value", stored as null.
export function blank(value: string | null | undefined): string | null {
  return value && value.trim() !== "" ? value : null;
}

export interface Paging {
  limit: number | null;
  offset: number;
}

function whole(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw badRequest(`${name} must be a whole number`);
  }
  const n = Number(value);
  if (n < min || n > max) throw badRequest(`${name} must be from ${min} to ${max}`);
  return n;
}

export function parsePaging(query: Record<string, unknown>, defaultLimit: number | null): Paging {
  const limit = whole(query.limit, "limit", 1, 500);
  const offset = whole(query.offset, "offset", 0, 1_000_000) ?? 0;
  return { limit: limit ?? defaultLimit, offset };
}

export function paginate<T>(items: T[], paging: Paging): Page<T> {
  const slice =
    paging.limit === null
      ? items.slice(paging.offset)
      : items.slice(paging.offset, paging.offset + paging.limit);
  return { items: slice, total: items.length };
}
