// Hand-written rules for Session: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { sessions, sessions_speakers, type Session } from "../db/session-schema.ts";
import { speakers } from "../db/speaker-schema.ts";
import type { CreateSession, UpdateSession } from "../shared/session.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MAX_SPEAKERS = 4;
const MIN_MINUTES = 15;
const MAX_MINUTES = 180;

/** Two sessions overlap when [startsAt, endsAt) of one meets the other's. */
const OVERLAP = (startsAt: string, endsAt: string) =>
  sql`${sessions.startsAt} < ${endsAt}::timestamptz and ${sessions.endsAt} > ${startsAt}::timestamptz`;

/** The times of a session: it must end after it starts and last from 15 minutes to 3 hours. */
function checkTimes(startsAt: string, endsAt: string): void {
  const minutes = (Date.parse(endsAt) - Date.parse(startsAt)) / 60_000;
  if (!(minutes > 0)) throw new HttpError(400, "Ends must be after starts");
  if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    throw new HttpError(400, "A session must last from 15 minutes to 3 hours");
  }
}

/** The speaker ids a session holds now. */
async function speakersOf(tx: Tx, sessionId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: sessions_speakers.SpeakerId })
    .from(sessions_speakers)
    .where(eq(sessions_speakers.SessionId, sessionId));
  return rows.map((r) => r.id);
}

/**
 * The reason a session with this room, times and speakers clashes with another live (not cancelled) session,
 * or undefined when it is free. `id` leaves the session itself out of the check.
 */
async function clashWith(
  tx: Tx,
  s: { id?: string; roomId: string; startsAt: string; endsAt: string },
  speakerIds: string[],
): Promise<string | undefined> {
  const notSelf = s.id === undefined ? undefined : ne(sessions.id, s.id);
  const [room] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.roomId, s.roomId), ne(sessions.status, "cancelled"), notSelf, OVERLAP(s.startsAt, s.endsAt)))
    .limit(1);
  if (room) return "That room already has a session at that time";
  if (speakerIds.length === 0) return undefined;
  const [busy] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .innerJoin(sessions_speakers, eq(sessions_speakers.SessionId, sessions.id))
    .where(
      and(
        inArray(sessions_speakers.SpeakerId, speakerIds),
        ne(sessions.status, "cancelled"),
        notSelf,
        OVERLAP(s.startsAt, s.endsAt),
      ),
    )
    .limit(1);
  if (busy) return "A speaker is already in another session at that time";
  return undefined;
}

/**
 * Sets every speaker's sessionCount: the sessions of theirs that are not cancelled. `exceptSessionId` leaves one
 * session out (used before that session is deleted).
 */
async function recountAll(tx: Tx, exceptSessionId?: string): Promise<void> {
  const rows = await tx
    .select({ speakerId: sessions_speakers.SpeakerId, n: sql<number>`count(*)::int` })
    .from(sessions_speakers)
    .innerJoin(sessions, eq(sessions.id, sessions_speakers.SessionId))
    .where(
      and(
        ne(sessions.status, "cancelled"),
        exceptSessionId === undefined ? undefined : ne(sessions.id, exceptSessionId),
      ),
    )
    .groupBy(sessions_speakers.SpeakerId);
  await tx.update(speakers).set({ sessionCount: 0 });
  for (const r of rows) {
    await tx.update(speakers).set({ sessionCount: r.n }).where(eq(speakers.id, r.speakerId));
  }
}

function checkSpeakerIds(ids: string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length === 0) throw new HttpError(409, "A session needs at least one speaker");
  if (unique.length > MAX_SPEAKERS) throw new HttpError(409, "A session can have at most 4 speakers");
  return unique;
}

/**
 * Runs on POST /sessions after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateSession, ctx: HookContext): Promise<CreateSession> {
  checkTimes(input.startsAt, input.endsAt);
  const raw = (input as { speakerIds?: string[] }).speakerIds;
  if (raw !== undefined) {
    const ids = checkSpeakerIds(raw);
    const problem = await clashWith(ctx.db, { roomId: input.roomId, startsAt: input.startsAt, endsAt: input.endsAt }, ids);
    if (problem) throw new HttpError(409, problem);
  }
  return input;
}

/**
 * Runs on POST /sessions after the insert, with the stored row. For follow-up work, such as settling a field
 * only the server sets: the response is the row as stored after this hook, read again. An error thrown here
 * answers the request with it and undoes the insert: the hook and the insert run in one transaction (ctx.db).
 */
export async function afterCreate(_row: Session, ctx: HookContext): Promise<void> {
  await recountAll(ctx.db);
}

/**
 * Runs on PATCH /sessions/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Session, change: Change<UpdateSession>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "cancelled") {
    throw new HttpError(409, "A cancelled session can't be changed until it is reopened");
  }
  const input = change.input as UpdateSession & { speakerIds?: string[] };
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  if (input.startsAt !== undefined || input.endsAt !== undefined) checkTimes(startsAt, endsAt);
  const roomId = input.roomId ?? row.roomId;
  const speakerIds =
    input.speakerIds !== undefined ? checkSpeakerIds(input.speakerIds) : await speakersOf(ctx.db, row.id);
  const problem = await clashWith(ctx.db, { id: row.id, roomId, startsAt, endsAt }, speakerIds);
  if (problem) throw new HttpError(409, problem);
}

/**
 * Runs on PATCH /sessions/:id
 * after the write, with the stored row and the row before. For follow-up work.
 * An error thrown here answers the request with it and undoes the write: the hook and the write run in one
 * transaction (ctx.db).
 */
export async function afterUpdate(_row: Session, _before: Session, ctx: HookContext): Promise<void> {
  await recountAll(ctx.db);
}

/**
 * Runs on DELETE /sessions/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Session, ctx: HookContext): Promise<void> {
  await recountAll(ctx.db, row.id);
}

/**
 * The effect of the transition POST /sessions/:id/publish (draft -> published): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function publish(row: Session, _before: Session, _body: unknown, _ctx: HookContext): Promise<Session> {
  if (row.abstract === null || row.abstract.trim() === "") {
    throw new HttpError(409, "Add an abstract before publishing the session");
  }
  return row;
}

/**
 * The effect of the transition POST /sessions/:id/cancel (draft or published -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  await recountAll(ctx.db);
  return row;
}

/**
 * The effect of the transition POST /sessions/:id/reopen (cancelled -> draft): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function reopen(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  const speakerIds = await speakersOf(ctx.db, row.id);
  const problem = await clashWith(
    ctx.db,
    { id: row.id, roomId: row.roomId, startsAt: row.startsAt, endsAt: row.endsAt },
    speakerIds,
  );
  if (problem) throw new HttpError(409, `The session can't be reopened: ${problem.toLowerCase()}`);
  await recountAll(ctx.db);
  return row;
}
