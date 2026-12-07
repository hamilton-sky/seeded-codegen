// Hand-written rules for Session: the hooks the generated router calls and the effects of its transitions.
import { sql } from "drizzle-orm";
import type { Session } from "../db/session-schema.ts";
import type { CreateSession, UpdateSession } from "../shared/session.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MIN_MINUTES = 15;
const MAX_MINUTES = 180;
const MAX_SPEAKERS = 4;

type Rows = { rows: Record<string, unknown>[] };

async function q(tx: Tx, query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
  const r = (await tx.execute(query)) as unknown as Rows;
  return r.rows ?? [];
}

function toIso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

/** A session lasts from 15 minutes up to 3 hours. */
function checkDuration(startsAt: unknown, endsAt: unknown): void {
  if (startsAt == null || endsAt == null) return;
  const ms = Date.parse(toIso(endsAt)) - Date.parse(toIso(startsAt));
  if (Number.isNaN(ms)) return;
  if (ms <= 0) throw new HttpError(400, "A session must end after it starts");
  const minutes = ms / 60000;
  if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    throw new HttpError(400, "A session must last from 15 minutes up to 3 hours");
  }
}

/** Speaker ids sent in a body, if any (counted without repeats). */
function sentSpeakerIds(input: unknown): string[] | undefined {
  const v = (input as { speakerIds?: unknown } | null)?.speakerIds;
  if (!Array.isArray(v)) return undefined;
  return [...new Set(v.filter((x): x is string => typeof x === "string"))];
}

function checkSpeakerCount(n: number, cancelled: boolean): void {
  if (n > MAX_SPEAKERS) throw new HttpError(409, "A session can have at most 4 speakers");
  if (n < 1 && !cancelled) throw new HttpError(409, "A session needs at least one speaker");
}

/** Every speaker's session count: the sessions they are in that are not cancelled (one session left out, when deleting it). */
async function recountSpeakers(tx: Tx, excludeSessionId?: string): Promise<void> {
  const ex = excludeSessionId ?? "";
  await tx.execute(sql`UPDATE speakers SET session_count = (
    SELECT count(*)::int FROM sessions_speakers ss JOIN sessions s ON s.id = ss._session_id
    WHERE ss._speaker_id = speakers.id AND s.status <> 'cancelled' AND s.id <> ${ex})`);
}

/** The room must be free while the session runs (cancelled sessions don't count). */
async function checkRoom(tx: Tx, row: Session): Promise<void> {
  if (row.status === "cancelled") return;
  const clash = await q(tx, sql`SELECT s.title FROM sessions s
    WHERE s.room_id = ${row.roomId} AND s.id <> ${row.id} AND s.status <> 'cancelled'
      AND s.starts_at < ${toIso(row.endsAt)}::timestamptz AND s.ends_at > ${toIso(row.startsAt)}::timestamptz
    LIMIT 1`);
  if (clash.length > 0) {
    throw new HttpError(409, `This room already hosts "${String(clash[0].title)}" at that time`);
  }
}

/** The session's speakers: 1 to 4, and none of them in another session at the same time. */
async function checkSpeakers(tx: Tx, row: Session): Promise<void> {
  const cancelled = row.status === "cancelled";
  const count = await q(tx, sql`SELECT count(*)::int AS n FROM sessions_speakers WHERE _session_id = ${row.id}`);
  checkSpeakerCount(Number(count[0]?.n ?? 0), cancelled);
  if (cancelled) return;
  const clash = await q(tx, sql`SELECT sp.full_name, s.title FROM sessions_speakers a
    JOIN sessions_speakers b ON b._speaker_id = a._speaker_id AND b._session_id <> a._session_id
    JOIN sessions s ON s.id = b._session_id
    JOIN speakers sp ON sp.id = a._speaker_id
    WHERE a._session_id = ${row.id} AND s.status <> 'cancelled'
      AND s.starts_at < ${toIso(row.endsAt)}::timestamptz AND s.ends_at > ${toIso(row.startsAt)}::timestamptz
    LIMIT 1`);
  if (clash.length > 0) {
    throw new HttpError(409, `${String(clash[0].full_name)} is already speaking in "${String(clash[0].title)}" at that time`);
  }
}

async function loadSession(tx: Tx, id: string): Promise<Session | undefined> {
  const rows = await q(tx, sql`SELECT id, status, room_id, starts_at, ends_at FROM sessions WHERE id = ${id}`);
  const r = rows[0];
  if (!r) return undefined;
  return { id: String(r.id), status: r.status, roomId: r.room_id, startsAt: toIso(r.starts_at), endsAt: toIso(r.ends_at) } as unknown as Session;
}

async function checkAll(tx: Tx, row: Session): Promise<void> {
  const fresh = (await loadSession(tx, row.id)) ?? row;
  await checkRoom(tx, fresh);
  await checkSpeakers(tx, fresh);
  await recountSpeakers(tx);
}

export async function beforeCreate(input: CreateSession, _ctx: HookContext): Promise<CreateSession> {
  checkDuration(input.startsAt, input.endsAt);
  const ids = sentSpeakerIds(input);
  if (ids !== undefined) checkSpeakerCount(ids.length, false);
  return input;
}

export async function afterCreate(row: Session, ctx: HookContext): Promise<void> {
  await checkAll(ctx.db, row);
}

export async function beforeUpdate(row: Session, change: Change<UpdateSession>, _ctx: HookContext): Promise<void> {
  if (row.status === "cancelled") {
    throw new HttpError(409, "A cancelled session can't be changed; reopen it first");
  }
  if (change.op === "counter") return;
  const input = (change.input ?? {}) as Partial<CreateSession>;
  checkDuration(input.startsAt ?? row.startsAt, input.endsAt ?? row.endsAt);
  const ids = sentSpeakerIds(input);
  if (ids !== undefined) checkSpeakerCount(ids.length, false);
}

export async function afterUpdate(row: Session, _before: Session, ctx: HookContext): Promise<void> {
  await checkAll(ctx.db, row);
}

export async function beforeDelete(row: Session, ctx: HookContext): Promise<void> {
  await recountSpeakers(ctx.db, row.id);
}

export async function publish(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  if (row.abstract == null || row.abstract.trim() === "") {
    throw new HttpError(409, "Write an abstract before publishing the session");
  }
  await recountSpeakers(ctx.db);
  return row;
}

export async function cancel(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  await recountSpeakers(ctx.db);
  return row;
}

export async function reopen(row: Session, _before: Session, _body: unknown, ctx: HookContext): Promise<Session> {
  await checkAll(ctx.db, row);
  return row;
}
