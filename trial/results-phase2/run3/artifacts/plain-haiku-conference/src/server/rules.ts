import { and, asc, eq, gt, lt, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { sessionSpeakers, sessionTracks, sessions } from "../db/schema.ts";
import { HttpError } from "./errors.ts";

type SessionRow = typeof sessions.$inferSelect;

/** Dates go out in UTC, as `2031-09-15T09:30:00Z`. */
export function isoUtc(d: Date): string {
  return d.toISOString().replace(".000Z", "Z");
}

export interface SessionDto {
  id: string;
  title: string;
  abstract: string | null;
  roomId: string;
  startsAt: string;
  endsAt: string;
  level: string;
  tracks: string[];
  speakerIds: string[];
  status: string;
}

export async function speakerIdsOf(db: Db, sessionId: string): Promise<string[]> {
  const rows = await db
    .select({ speakerId: sessionSpeakers.speakerId })
    .from(sessionSpeakers)
    .where(eq(sessionSpeakers.sessionId, sessionId))
    .orderBy(asc(sessionSpeakers.position));
  return rows.map((r) => r.speakerId);
}

export async function sessionDto(db: Db, row: SessionRow): Promise<SessionDto> {
  const tracks = await db
    .select({ track: sessionTracks.track })
    .from(sessionTracks)
    .where(eq(sessionTracks.sessionId, row.id))
    .orderBy(asc(sessionTracks.position));
  return {
    id: row.id,
    title: row.title,
    abstract: row.abstract ?? null,
    roomId: row.roomId,
    startsAt: isoUtc(row.startsAt),
    endsAt: isoUtc(row.endsAt),
    level: row.level,
    tracks: tracks.map((t) => t.track),
    speakerIds: await speakerIdsOf(db, row.id),
    status: row.status,
  };
}

export async function findSession(db: Db, id: string): Promise<SessionRow> {
  const [row] = await db.select().from(sessions).where(eq(sessions.id, id));
  if (!row) throw new HttpError(404, "Session not found");
  return row;
}

/** Replaces a session's tracks and speakers, keeping the order given. */
export async function writeLinks(db: Db, sessionId: string, tracks: string[], speakerIds: string[]) {
  await db.delete(sessionTracks).where(eq(sessionTracks.sessionId, sessionId));
  await db.delete(sessionSpeakers).where(eq(sessionSpeakers.sessionId, sessionId));
  if (tracks.length) {
    await db.insert(sessionTracks).values(tracks.map((track, position) => ({ sessionId, track, position })));
  }
  if (speakerIds.length) {
    await db
      .insert(sessionSpeakers)
      .values(speakerIds.map((speakerId, position) => ({ sessionId, speakerId, position })));
  }
}

/**
 * Refuses (409) when the room, or any of the speakers, already has a live session
 * overlapping [startsAt, endsAt). Cancelled sessions and the session itself are ignored.
 * Touching at a boundary is fine.
 */
export async function assertNoClash(
  db: Db,
  opts: { excludeId?: string; roomId: string; startsAt: Date; endsAt: Date; speakerIds: string[] },
) {
  const candidates = await db
    .select()
    .from(sessions)
    .where(
      and(
        ne(sessions.status, "cancelled"),
        lt(sessions.startsAt, opts.endsAt),
        gt(sessions.endsAt, opts.startsAt),
        opts.excludeId ? ne(sessions.id, opts.excludeId) : undefined,
      ),
    );
  for (const other of candidates) {
    if (other.roomId === opts.roomId) {
      throw new HttpError(409, "That room already hosts another session at that time");
    }
    const theirs = await speakerIdsOf(db, other.id);
    if (theirs.some((id) => opts.speakerIds.includes(id))) {
      throw new HttpError(409, "A speaker is already in another session at that time");
    }
  }
}
