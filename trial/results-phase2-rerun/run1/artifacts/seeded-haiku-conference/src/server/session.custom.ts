// Hand-written rules for Session: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { sessions, sessions_speakers, type Session } from "../db/session-schema.ts";
import { speakers } from "../db/speaker-schema.ts";
import type { CreateSession, UpdateSession } from "../shared/session.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const CANCELLED = "A cancelled session can't be changed until it is reopened";
const ROOM_CLASH = "That room already has a session at this time";
const SPEAKER_CLASH = "A speaker is already in another session at this time";
const MAX_SPEAKERS = "A session can have at most four speakers";
const MIN_SPEAKERS = "A session needs at least one speaker";

/** Ends after starts, and lasts from 15 minutes up to 3 hours. */
function checkWindow(startsAt: Date | string, endsAt: Date | string): void {
  const minutes = (new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60000;
  if (!(minutes > 0)) throw new HttpError(400, "Ends must be after starts");
  if (minutes < 15) throw new HttpError(400, "A session must last at least 15 minutes");
  if (minutes > 180) throw new HttpError(400, "A session can last at most 3 hours");
}

async function loadSession(tx: Tx, id: string): Promise<Session> {
  const [row] = await tx.select().from(sessions).where(eq(sessions.id, id));
  if (!row) throw new HttpError(404, "Session not found");
  return row;
}

async function speakerIdsOf(tx: Tx, sessionId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: sessions_speakers.SpeakerId })
    .from(sessions_speakers)
    .where(eq(sessions_speakers.SessionId, sessionId));
  return rows.map((r) => r.id);
}

/** A session that is not cancelled has one to four speakers. */
function checkSpeakerCount(row: Session, ids: string[]): void {
  if (ids.length > 4) throw new HttpError(409, MAX_SPEAKERS);
  if (ids.length === 0 && row.status !== "cancelled") throw new HttpError(409, MIN_SPEAKERS);
}

/** A published session keeps its abstract. */
function checkPublishable(row: Session): void {
  if (row.status === "published" && !row.abstract?.trim()) {
    throw new HttpError(409, "A published session needs an abstract");
  }
}

/** No other live session in the same room, and none of the speakers, at an overlapping time. */
async function checkClashes(tx: Tx, row: Session, speakerIds: string[]): Promise<void> {
  if (row.status === "cancelled") return;
  const overlaps = [
    ne(sessions.id, row.id),
    ne(sessions.status, "cancelled"),
    lt(sessions.startsAt, row.endsAt),
    gt(sessions.endsAt, row.startsAt),
  ];
  const room = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.roomId, row.roomId), ...overlaps))
    .limit(1);
  if (room.length > 0) throw new HttpError(409, ROOM_CLASH);

  if (speakerIds.length > 0) {
    const busy = await tx
      .select({ id: sessions.id })
      .from(sessions_speakers)
      .innerJoin(sessions, eq(sessions.id, sessions_speakers.SessionId))
      .where(and(inArray(sessions_speakers.SpeakerId, speakerIds), ...overlaps))
      .limit(1);
    if (busy.length > 0) throw new HttpError(409, SPEAKER_CLASH);
  }
}

/**
 * Sets every speaker's sessionCount to the number of their sessions that are not cancelled. `exceptSession` leaves
 * one session out of the count (used before that session is deleted).
 */
async function refreshCounts(tx: Tx, exceptSession?: string): Promise<void> {
  const skip = exceptSession === undefined ? sql`true` : sql`s.id <> ${exceptSession}`;
  await tx.execute(sql`
    update "speakers" set "session_count" = (
      select count(*)::int from "sessions_speakers" ss
      join "sessions" s on s.id = ss."_session_id"
      where ss."_speaker_id" = "speakers"."id" and s.status <> 'cancelled' and ${skip}
    )`);
}

async function requireSpeaker(tx: Tx, id: string): Promise<void> {
  const [s] = await tx.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, id));
  if (!s) throw new HttpError(404, "Speaker not found");
}

function speakerIdFrom(body: unknown): string {
  const id = (body as { speakerId?: unknown } | null | undefined)?.speakerId;
  if (typeof id !== "string" || id === "") throw new HttpError(400, "Send the speaker's id as speakerId");
  return id;
}

/**
 * Runs on POST /sessions after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateSession, _ctx: HookContext): Promise<CreateSession> {
  checkWindow(input.startsAt, input.endsAt);
  return input;
}

/**
 * Runs on POST /sessions after the insert, with the stored row. For follow-up work, such as settling a field
 * only the server sets: the response is the row as stored after this hook, read again. An error thrown here
 * answers the request with it and undoes the insert: the hook and the insert run in one transaction (ctx.db).
 */
export async function afterCreate(row: Session, ctx: HookContext): Promise<void> {
  const ids = await speakerIdsOf(ctx.db, row.id);
  checkSpeakerCount(row, ids);
  checkPublishable(row);
  await checkClashes(ctx.db, row, ids);
  await refreshCounts(ctx.db);
}

/**
 * Runs on PATCH /sessions/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Session, change: Change<UpdateSession>, _ctx: HookContext): Promise<void> {
  if (row.status === "cancelled") throw new HttpError(409, CANCELLED);
  if (change.op === "counter") return;
  checkWindow(change.input.startsAt ?? row.startsAt, change.input.endsAt ?? row.endsAt);
}

/**
 * Runs on PATCH /sessions/:id
 * after the write, with the stored row and the row before. For follow-up work.
 * An error thrown here answers the request with it and undoes the write: the hook and the write run in one
 * transaction (ctx.db).
 */
export async function afterUpdate(row: Session, _before: Session, ctx: HookContext): Promise<void> {
  const ids = await speakerIdsOf(ctx.db, row.id);
  checkSpeakerCount(row, ids);
  checkPublishable(row);
  await checkClashes(ctx.db, row, ids);
  await refreshCounts(ctx.db);
}

/**
 * Runs on DELETE /sessions/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Session, ctx: HookContext): Promise<void> {
  await refreshCounts(ctx.db, row.id);
}

/**
 * POST /sessions/:id/add-speaker ("Add speaker"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns. Body: { "speakerId": "<id>" }.
 */
export async function addSpeaker(row: Session, body: unknown, ctx: HookContext): Promise<Session> {
  const speakerId = speakerIdFrom(body);
  if (row.status === "cancelled") throw new HttpError(409, CANCELLED);
  await requireSpeaker(ctx.db, speakerId);
  const ids = await speakerIdsOf(ctx.db, row.id);
  if (ids.includes(speakerId)) return loadSession(ctx.db, row.id);
  if (ids.length >= 4) throw new HttpError(409, MAX_SPEAKERS);
  const next = [...ids, speakerId];
  await checkClashes(ctx.db, row, next);
  await ctx.db.insert(sessions_speakers).values({ SessionId: row.id, SpeakerId: speakerId });
  await refreshCounts(ctx.db);
  return loadSession(ctx.db, row.id);
}

/**
 * POST /sessions/:id/remove-speaker ("Remove speaker"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns. Body: { "speakerId": "<id>" }.
 */
export async function removeSpeaker(row: Session, body: unknown, ctx: HookContext): Promise<Session> {
  const speakerId = speakerIdFrom(body);
  if (row.status === "cancelled") throw new HttpError(409, CANCELLED);
  await requireSpeaker(ctx.db, speakerId);
  const ids = await speakerIdsOf(ctx.db, row.id);
  if (!ids.includes(speakerId)) return loadSession(ctx.db, row.id);
  if (ids.length <= 1) throw new HttpError(409, MIN_SPEAKERS);
  await ctx.db
    .delete(sessions_speakers)
    .where(and(eq(sessions_speakers.SessionId, row.id), eq(sessions_speakers.SpeakerId, speakerId)));
  await refreshCounts(ctx.db);
  return loadSession(ctx.db, row.id);
}

/**
 * The effect of the transition POST /sessions/:id/publish (draft -> published): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function publish(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  if (!row.abstract?.trim()) throw new HttpError(409, "A session needs an abstract before it is published");
  await refreshCounts(ctx.db);
  return loadSession(ctx.db, row.id);
}

/**
 * The effect of the transition POST /sessions/:id/cancel (draft or published -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  await refreshCounts(ctx.db);
  return loadSession(ctx.db, row.id);
}

/**
 * The effect of the transition POST /sessions/:id/reopen (cancelled -> draft): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function reopen(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  const ids = await speakerIdsOf(ctx.db, row.id);
  await checkClashes(ctx.db, row, ids);
  await refreshCounts(ctx.db);
  return loadSession(ctx.db, row.id);
}
