import { and, asc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { rooms, sessionSpeakers, sessions, speakers, type SessionRow } from "../db/schema.ts";
import type { Session, Level, Status, Track } from "../shared/sessions.ts";
import { conflict, isoUtc, notFound } from "./http.ts";

/** Anything that can run queries: the database or a transaction. */
export type Exec = Pick<Db, "select" | "insert" | "update" | "delete">;

export async function speakerIdsBySession(db: Exec, ids: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return map;
  const links = await db
    .select()
    .from(sessionSpeakers)
    .where(inArray(sessionSpeakers.sessionId, ids))
    .orderBy(asc(sessionSpeakers.position));
  for (const link of links) map.get(link.sessionId)?.push(link.speakerId);
  return map;
}

export function toSession(row: SessionRow, speakerIds: string[]): Session {
  return {
    id: row.id,
    title: row.title,
    abstract: row.abstract,
    roomId: row.roomId,
    startsAt: isoUtc(row.startsAt),
    endsAt: isoUtc(row.endsAt),
    level: row.level as Level,
    tracks: row.tracks as Track[],
    speakerIds,
    status: row.status as Status,
  };
}

export async function serialize(db: Exec, rows: SessionRow[]): Promise<Session[]> {
  const map = await speakerIdsBySession(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => toSession(r, map.get(r.id) ?? []));
}

export async function loadSessionRow(db: Exec, id: string): Promise<SessionRow> {
  const [row] = await db.select().from(sessions).where(eq(sessions.id, id));
  if (!row) throw notFound(`Session ${id} not found`);
  return row;
}

export async function loadSession(db: Exec, id: string): Promise<Session> {
  const row = await loadSessionRow(db, id);
  return (await serialize(db, [row]))[0];
}

const when = (d: Date) =>
  d.toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";

/**
 * Refuses (409) when a room or a speaker would be in two sessions at once.
 * Cancelled sessions, and the session itself, don't count. Back-to-back sessions are fine.
 */
export async function assertNoClash(
  db: Exec,
  plan: { id: string | null; roomId: string; startsAt: Date; endsAt: Date; speakerIds: string[] },
): Promise<void> {
  const overlapping = and(
    ne(sessions.status, "cancelled"),
    lt(sessions.startsAt, plan.endsAt),
    gt(sessions.endsAt, plan.startsAt),
    plan.id ? ne(sessions.id, plan.id) : undefined,
  );
  const [roomClash] = await db
    .select({ title: sessions.title, startsAt: sessions.startsAt, room: rooms.name })
    .from(sessions)
    .innerJoin(rooms, eq(rooms.id, sessions.roomId))
    .where(and(eq(sessions.roomId, plan.roomId), overlapping))
    .orderBy(asc(sessions.startsAt))
    .limit(1);
  if (roomClash) {
    throw conflict(
      `Room "${roomClash.room}" is already taken by "${roomClash.title}" (${when(roomClash.startsAt)}) at that time`,
    );
  }
  if (plan.speakerIds.length === 0) return;
  const [speakerClash] = await db
    .select({ title: sessions.title, startsAt: sessions.startsAt, speaker: speakers.fullName })
    .from(sessionSpeakers)
    .innerJoin(sessions, eq(sessions.id, sessionSpeakers.sessionId))
    .innerJoin(speakers, eq(speakers.id, sessionSpeakers.speakerId))
    .where(and(inArray(sessionSpeakers.speakerId, plan.speakerIds), overlapping))
    .orderBy(asc(sessions.startsAt))
    .limit(1);
  if (speakerClash) {
    throw conflict(
      `${speakerClash.speaker} is already speaking in "${speakerClash.title}" (${when(speakerClash.startsAt)}) at that time`,
    );
  }
}

/** Replaces a session's speakers, keeping the given order. */
export async function setSpeakers(db: Exec, sessionId: string, speakerIds: string[]): Promise<void> {
  await db.delete(sessionSpeakers).where(eq(sessionSpeakers.sessionId, sessionId));
  if (speakerIds.length) {
    await db
      .insert(sessionSpeakers)
      .values(speakerIds.map((speakerId, position) => ({ sessionId, speakerId, position })));
  }
}

/** Returns the ids among `ids` that are not speakers. */
export async function unknownSpeakers(db: Exec, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const found = await db.select({ id: speakers.id }).from(speakers).where(inArray(speakers.id, ids));
  const known = new Set(found.map((f) => f.id));
  return ids.filter((id) => !known.has(id));
}

export async function roomExists(db: Exec, id: string): Promise<boolean> {
  const [row] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, id));
  return Boolean(row);
}

export const notCancelledCount = sql<number>`(
  select count(*)::int from "session_speakers" ss
  inner join "sessions" s on s."id" = ss."session_id"
  where ss."speaker_id" = "speakers"."id" and s."status" <> 'cancelled'
)`.as("session_count");
