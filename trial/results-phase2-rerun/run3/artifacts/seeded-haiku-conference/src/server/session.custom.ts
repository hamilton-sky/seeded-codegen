// Hand-written rules for Session: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { sessions, sessions_speakers, type Session } from "../db/session-schema.ts";
import { speakers } from "../db/speaker-schema.ts";
import type { CreateSession, UpdateSession } from "../shared/session.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MIN_SPEAKERS = 1;
const MAX_SPEAKERS = 4;

async function speakerIdsOf(tx: Tx, sessionId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: sessions_speakers.SpeakerId })
    .from(sessions_speakers)
    .where(eq(sessions_speakers.SessionId, sessionId));
  return rows.map((r) => r.id);
}

async function checkSpeakerCount(tx: Tx, sessionId: string): Promise<void> {
  const n = (await speakerIdsOf(tx, sessionId)).length;
  if (n < MIN_SPEAKERS) throw new HttpError(409, "A session needs at least one speaker");
  if (n > MAX_SPEAKERS) throw new HttpError(409, "A session can have at most four speakers");
}

/** True when the row's room, or one of the given speakers, is in another live session that overlaps its time. */
async function clashes(
  tx: Tx,
  row: { id: string; roomId: string; startsAt: string | Date; endsAt: string | Date },
  speakerIds: string[],
): Promise<boolean> {
  const overlap = and(
    ne(sessions.id, row.id),
    ne(sessions.status, "cancelled"),
    sql`${sessions.startsAt} < ${row.endsAt}::timestamptz`,
    sql`${sessions.endsAt} > ${row.startsAt}::timestamptz`,
  );
  const [inRoom] = await tx.select({ id: sessions.id }).from(sessions).where(and(overlap, eq(sessions.roomId, row.roomId))).limit(1);
  if (inRoom) return true;
  if (speakerIds.length === 0) return false;
  const [withSpeaker] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .innerJoin(sessions_speakers, eq(sessions_speakers.SessionId, sessions.id))
    .where(and(overlap, inArray(sessions_speakers.SpeakerId, speakerIds)))
    .limit(1);
  return withSpeaker !== undefined;
}

/** Recounts every speaker's live sessions (not cancelled), optionally leaving one session out (one being deleted). */
async function syncSessionCounts(tx: Tx, exceptSessionId?: string): Promise<void> {
  const skip = exceptSessionId === undefined ? sql`` : sql`and s.id <> ${exceptSessionId}`;
  await tx.execute(
    sql`update speakers set session_count = (select count(*)::int from sessions_speakers ss join sessions s on s.id = ss."_session_id" where ss."_speaker_id" = speakers.id and s.status <> 'cancelled' ${skip})`,
  );
}

function speakerIdFrom(body: unknown): string {
  const id = typeof body === "object" && body !== null ? (body as { speakerId?: unknown }).speakerId : undefined;
  if (typeof id !== "string" || id.trim() === "") throw new HttpError(400, "Send speakerId, the id of a speaker");
  return id;
}

async function requireSpeaker(tx: Tx, speakerId: string): Promise<void> {
  const [spk] = await tx.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, speakerId));
  if (!spk) throw new HttpError(404, "Speaker not found");
}

function refuseIfCancelled(row: Session): void {
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled session can't be changed until it is reopened");
}

/**
 * Runs on POST /sessions after the body validated, before the insert.
 */
export async function beforeCreate(input: CreateSession, _ctx: HookContext): Promise<CreateSession> {
  return input;
}

/**
 * Runs on POST /sessions after the insert: the speaker count, and no speaker in another session at that time.
 */
export async function afterCreate(row: Session, ctx: HookContext): Promise<void> {
  await checkSpeakerCount(ctx.db, row.id);
  if (await clashes(ctx.db, row, await speakerIdsOf(ctx.db, row.id))) {
    throw new HttpError(409, "A speaker is already in another session at that time");
  }
  await syncSessionCounts(ctx.db);
}

/**
 * Runs on PATCH /sessions/:id before anything is written: a cancelled session can't be changed.
 */
export async function beforeUpdate(row: Session, _change: Change<UpdateSession>, _ctx: HookContext): Promise<void> {
  refuseIfCancelled(row);
}

/**
 * Runs on PATCH /sessions/:id after the write: the speaker count and clashes on the stored row.
 */
export async function afterUpdate(row: Session, _before: Session, ctx: HookContext): Promise<void> {
  await checkSpeakerCount(ctx.db, row.id);
  if (await clashes(ctx.db, row, await speakerIdsOf(ctx.db, row.id))) {
    throw new HttpError(409, "A speaker is already in another session at that time");
  }
  await syncSessionCounts(ctx.db);
}

/**
 * Runs on DELETE /sessions/:id before the delete: the row's speakers stop counting it once it is gone.
 */
export async function beforeDelete(row: Session, ctx: HookContext): Promise<void> {
  await syncSessionCounts(ctx.db, row.id);
}

/**
 * POST /sessions/:id/add-speaker with {"speakerId": "..."}. Adding a speaker already on the session changes nothing.
 */
export async function addSpeaker(row: Session, body: unknown, ctx: HookContext): Promise<Session> {
  const tx = ctx.db;
  const speakerId = speakerIdFrom(body);
  refuseIfCancelled(row);
  await requireSpeaker(tx, speakerId);
  const current = await speakerIdsOf(tx, row.id);
  if (current.includes(speakerId)) return row;
  if (current.length >= MAX_SPEAKERS) throw new HttpError(409, "A session can have at most four speakers");
  if (await clashes(tx, row, [speakerId])) throw new HttpError(409, "That speaker is already in another session at that time");
  await tx.insert(sessions_speakers).values({ SessionId: row.id, SpeakerId: speakerId });
  await syncSessionCounts(tx);
  return row;
}

/**
 * POST /sessions/:id/remove-speaker with {"speakerId": "..."}. Removing a speaker not on the session changes nothing.
 */
export async function removeSpeaker(row: Session, body: unknown, ctx: HookContext): Promise<Session> {
  const tx = ctx.db;
  const speakerId = speakerIdFrom(body);
  refuseIfCancelled(row);
  await requireSpeaker(tx, speakerId);
  const current = await speakerIdsOf(tx, row.id);
  if (!current.includes(speakerId)) return row;
  if (current.length <= MIN_SPEAKERS) throw new HttpError(409, "A session needs at least one speaker");
  await tx
    .delete(sessions_speakers)
    .where(and(eq(sessions_speakers.SessionId, row.id), eq(sessions_speakers.SpeakerId, speakerId)));
  await syncSessionCounts(tx);
  return row;
}

/**
 * POST /sessions/:id/publish: a session is never published without an abstract.
 */
export async function publish(row: Session, _before: Session, _body: unknown, _ctx: HookContext): Promise<Session> {
  if (!row.abstract || row.abstract.trim() === "") {
    throw new HttpError(409, "A session needs an abstract before it can be published");
  }
  return row;
}

/**
 * POST /sessions/:id/cancel: the session stops counting for its speakers.
 */
export async function cancel(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  await syncSessionCounts(ctx.db);
  return row;
}

/**
 * POST /sessions/:id/reopen: back as a draft only while its room and speakers are free at its time.
 */
export async function reopen(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  const speakerIds = await speakerIdsOf(ctx.db, row.id);
  if (await clashes(ctx.db, row, speakerIds)) {
    throw new HttpError(409, "Its room or a speaker is taken at that time, so the session can't be reopened");
  }
  await syncSessionCounts(ctx.db);
  return row;
}
