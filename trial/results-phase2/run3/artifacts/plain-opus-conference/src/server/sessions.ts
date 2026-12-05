import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { rooms, sessionSpeakers, sessions, speakers } from "../db/schema.ts";
import {
  LEVELS,
  MAX_SPEAKERS,
  STATUSES,
  TRACKS,
  checkTimes,
  sessionCreateSchema,
  sessionPatchSchema,
  unique,
} from "../shared/sessions.ts";
import type { Level, Page, Session, Status, Track } from "../shared/sessions.ts";
import { badRequest, conflict, iso, notFound, parseBody, queryList, queryOne, serial } from "./http.ts";

type SessionRow = typeof sessions.$inferSelect;

async function hydrate(db: DB, rows: SessionRow[]): Promise<Session[]> {
  if (rows.length === 0) return [];
  const links = await db
    .select()
    .from(sessionSpeakers)
    .where(
      inArray(
        sessionSpeakers.sessionId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(sessionSpeakers.position));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    abstract: r.abstract,
    roomId: r.roomId,
    startsAt: iso(r.startsAt),
    endsAt: iso(r.endsAt),
    level: r.level as Level,
    tracks: r.tracks as Track[],
    speakerIds: links.filter((l) => l.sessionId === r.id).map((l) => l.speakerId),
    status: r.status as Status,
  }));
}

export async function findSession(db: DB, id: string): Promise<Session | undefined> {
  const rows = await db.select().from(sessions).where(eq(sessions.id, id));
  const [s] = await hydrate(db, rows);
  return s;
}

export type SessionQuery = {
  q?: string;
  roomId?: string;
  speakerIds?: string[];
  tracks?: string[];
  level?: string;
  status?: string;
  startsFrom?: Date;
  startsBefore?: Date;
  limit: number;
  offset: number;
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function listSessions(db: DB, query: SessionQuery): Promise<Page<Session>> {
  const conds: (SQL | undefined)[] = [];
  for (const word of (query.q ?? "").split(/\s+/).filter(Boolean)) {
    const pattern = `%${escapeLike(word)}%`;
    conds.push(sql`(${sessions.title} ilike ${pattern} or coalesce(${sessions.abstract}, '') ilike ${pattern})`);
  }
  if (query.roomId) conds.push(eq(sessions.roomId, query.roomId));
  for (const sid of query.speakerIds ?? []) {
    conds.push(
      sql`exists (select 1 from session_speakers x where x.session_id = ${sessions.id} and x.speaker_id = ${sid})`,
    );
  }
  if (query.tracks && query.tracks.length) {
    conds.push(sql`${sessions.tracks} @> ${JSON.stringify(unique(query.tracks))}::jsonb`);
  }
  if (query.level) conds.push(eq(sessions.level, query.level));
  if (query.status) conds.push(eq(sessions.status, query.status));
  if (query.startsFrom) conds.push(gte(sessions.startsAt, query.startsFrom));
  if (query.startsBefore) conds.push(lt(sessions.startsAt, query.startsBefore));
  const where = and(...conds);
  const rows = await db
    .select()
    .from(sessions)
    .where(where)
    .orderBy(asc(sessions.startsAt), asc(sessions.title), asc(sessions.id))
    .limit(query.limit)
    .offset(query.offset);
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(sessions).where(where);
  return { items: await hydrate(db, rows), total: Number(count?.n ?? 0) };
}

async function assertRoom(db: DB, roomId: string) {
  const [room] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw badRequest(`Unknown room: ${roomId}`);
}

async function assertSpeakers(db: DB, ids: string[]) {
  if (!ids.length) return;
  const found = await db.select({ id: speakers.id }).from(speakers).where(inArray(speakers.id, ids));
  const known = new Set(found.map((f) => f.id));
  const missing = ids.find((id) => !known.has(id));
  if (missing) throw badRequest(`Unknown speaker: ${missing}`);
}

type Slot = { excludeId?: string; roomId: string; startsAt: Date; endsAt: Date; speakerIds: string[] };

async function assertFree(db: DB, slot: Slot) {
  const overlap = and(
    ne(sessions.status, "cancelled"),
    lt(sessions.startsAt, slot.endsAt),
    gt(sessions.endsAt, slot.startsAt),
    slot.excludeId ? ne(sessions.id, slot.excludeId) : undefined,
  );
  const [roomHit] = await db
    .select({ title: sessions.title })
    .from(sessions)
    .where(and(overlap, eq(sessions.roomId, slot.roomId)))
    .limit(1);
  if (roomHit) throw conflict(`The room is already taken at that time by "${roomHit.title}"`);
  if (slot.speakerIds.length) {
    const [speakerHit] = await db
      .select({ title: sessions.title, name: speakers.fullName })
      .from(sessions)
      .innerJoin(sessionSpeakers, eq(sessionSpeakers.sessionId, sessions.id))
      .innerJoin(speakers, eq(speakers.id, sessionSpeakers.speakerId))
      .where(and(overlap, inArray(sessionSpeakers.speakerId, slot.speakerIds)))
      .limit(1);
    if (speakerHit) {
      throw conflict(`${speakerHit.name} is already speaking in "${speakerHit.title}" at that time`);
    }
  }
}

async function replaceSpeakers(db: DB, sessionId: string, speakerIds: string[]) {
  await db.delete(sessionSpeakers).where(eq(sessionSpeakers.sessionId, sessionId));
  if (speakerIds.length) {
    await db
      .insert(sessionSpeakers)
      .values(speakerIds.map((speakerId, position) => ({ sessionId, speakerId, position })));
  }
}

function parseTime(value: string | undefined, name: string): Date | undefined {
  if (value === undefined) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw badRequest(`${name} must be a date-time`);
  return d;
}

function parseInteger(value: string | undefined, name: string, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw badRequest(`${name} must be a whole number`);
  const n = Number(value);
  if (n < min || n > max) throw badRequest(`${name} must be between ${min} and ${max}`);
  return n;
}

async function mustFind(db: DB, id: string): Promise<Session> {
  const s = await findSession(db, id);
  if (!s) throw notFound("Session not found");
  return s;
}

const blankToNull = (v: string | null | undefined) => (v === undefined ? undefined : v === null || v.trim() === "" ? null : v);

export function sessionsRouter(db: DB) {
  const router = Router();

  router.get("/", async (req, res) => {
    const level = queryOne(req.query.level);
    const status = queryOne(req.query.status);
    const tracks = queryList(req.query.tracks).flatMap((t) => t.split(",")).filter(Boolean);
    if (level && !(LEVELS as readonly string[]).includes(level)) throw badRequest(`Unknown level: ${level}`);
    if (status && !(STATUSES as readonly string[]).includes(status)) throw badRequest(`Unknown status: ${status}`);
    const badTrack = tracks.find((t) => !(TRACKS as readonly string[]).includes(t));
    if (badTrack) throw badRequest(`Unknown track: ${badTrack}`);
    const page = await listSessions(db, {
      q: queryOne(req.query.q),
      roomId: queryOne(req.query.roomId),
      speakerIds: queryList(req.query.speakerIds),
      tracks,
      level,
      status,
      startsFrom: parseTime(queryOne(req.query["startsAt.gte"]), "startsAt.gte"),
      startsBefore: parseTime(queryOne(req.query["startsAt.lt"]), "startsAt.lt"),
      limit: parseInteger(queryOne(req.query.limit), "limit", 20, 1, 1000),
      offset: parseInteger(queryOne(req.query.offset), "offset", 0, 0, Number.MAX_SAFE_INTEGER),
    });
    res.json(page);
  });

  router.post("/", async (req, res) => {
    const session = await serial(async () => {
      const body = parseBody(sessionCreateSchema, req.body);
      const startsAt = new Date(body.startsAt);
      const endsAt = new Date(body.endsAt);
      const timeError = checkTimes(startsAt, endsAt);
      if (timeError) throw badRequest(timeError);
      const speakerIds = unique(body.speakerIds);
      await assertRoom(db, body.roomId);
      await assertSpeakers(db, speakerIds);
      await assertFree(db, { roomId: body.roomId, startsAt, endsAt, speakerIds });
      const id = randomUUID();
      await db.insert(sessions).values({
        id,
        title: body.title,
        abstract: blankToNull(body.abstract) ?? null,
        roomId: body.roomId,
        startsAt,
        endsAt,
        level: body.level,
        tracks: unique(body.tracks),
        status: "draft",
      });
      await replaceSpeakers(db, id, speakerIds);
      return mustFind(db, id);
    });
    res.status(201).json(session);
  });

  router.get("/:id", async (req, res) => {
    res.json(await mustFind(db, req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const session = await serial(async () => {
      const id = req.params.id;
      const current = await mustFind(db, id);
      const body = parseBody(sessionPatchSchema, req.body);
      if (current.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
      const startsAt = new Date(body.startsAt ?? current.startsAt);
      const endsAt = new Date(body.endsAt ?? current.endsAt);
      const timeError = checkTimes(startsAt, endsAt);
      if (timeError) throw badRequest(timeError);
      const roomId = body.roomId ?? current.roomId;
      const speakerIds = body.speakerIds ? unique(body.speakerIds) : current.speakerIds;
      if (body.roomId !== undefined) await assertRoom(db, roomId);
      if (body.speakerIds !== undefined) await assertSpeakers(db, speakerIds);
      const abstract = body.abstract !== undefined ? blankToNull(body.abstract) ?? null : current.abstract;
      if (current.status === "published" && !abstract?.trim()) {
        throw conflict("A published session needs an abstract");
      }
      await assertFree(db, { excludeId: id, roomId, startsAt, endsAt, speakerIds });
      await db
        .update(sessions)
        .set({
          title: body.title ?? current.title,
          abstract,
          roomId,
          startsAt,
          endsAt,
          level: body.level ?? current.level,
          tracks: body.tracks ? unique(body.tracks) : current.tracks,
        })
        .where(eq(sessions.id, id));
      if (body.speakerIds !== undefined) await replaceSpeakers(db, id, speakerIds);
      return mustFind(db, id);
    });
    res.json(session);
  });

  router.delete("/:id", async (req, res) => {
    await serial(async () => {
      await mustFind(db, req.params.id);
      await db.delete(sessions).where(eq(sessions.id, req.params.id));
    });
    res.status(204).end();
  });

  const setStatus = async (id: string, status: Status) => {
    await db.update(sessions).set({ status }).where(eq(sessions.id, id));
    return mustFind(db, id);
  };

  router.post("/:id/publish", async (req, res) => {
    const session = await serial(async () => {
      const s = await mustFind(db, req.params.id);
      if (s.status === "published") throw conflict("The session is already published");
      if (s.status === "cancelled") throw conflict("A cancelled session must be reopened before it is published");
      if (!s.abstract?.trim()) throw conflict("A session can't be published without an abstract");
      return setStatus(s.id, "published");
    });
    res.json(session);
  });

  router.post("/:id/cancel", async (req, res) => {
    const session = await serial(async () => {
      const s = await mustFind(db, req.params.id);
      if (s.status === "cancelled") throw conflict("The session is already cancelled");
      return setStatus(s.id, "cancelled");
    });
    res.json(session);
  });

  router.post("/:id/reopen", async (req, res) => {
    const session = await serial(async () => {
      const s = await mustFind(db, req.params.id);
      if (s.status !== "cancelled") throw conflict("Only a cancelled session can be reopened");
      await assertFree(db, {
        excludeId: s.id,
        roomId: s.roomId,
        startsAt: new Date(s.startsAt),
        endsAt: new Date(s.endsAt),
        speakerIds: s.speakerIds,
      });
      return setStatus(s.id, "draft");
    });
    res.json(session);
  });

  router.put("/:id/speakers/:speakerId", async (req, res) => {
    const session = await serial(async () => {
      const s = await mustFind(db, req.params.id);
      const speakerId = req.params.speakerId;
      const [speaker] = await db.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, speakerId));
      if (!speaker) throw notFound("Speaker not found");
      if (s.speakerIds.includes(speakerId)) return s;
      if (s.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
      if (s.speakerIds.length >= MAX_SPEAKERS) throw conflict("A session has at most four speakers");
      await assertFree(db, {
        excludeId: s.id,
        roomId: "",
        startsAt: new Date(s.startsAt),
        endsAt: new Date(s.endsAt),
        speakerIds: [speakerId],
      });
      await replaceSpeakers(db, s.id, [...s.speakerIds, speakerId]);
      return mustFind(db, s.id);
    });
    res.json(session);
  });

  router.delete("/:id/speakers/:speakerId", async (req, res) => {
    const session = await serial(async () => {
      const s = await mustFind(db, req.params.id);
      const speakerId = req.params.speakerId;
      const [speaker] = await db.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, speakerId));
      if (!speaker) throw notFound("Speaker not found");
      if (!s.speakerIds.includes(speakerId)) return s;
      if (s.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
      if (s.speakerIds.length <= 1) throw conflict("A session needs at least one speaker");
      await replaceSpeakers(
        db,
        s.id,
        s.speakerIds.filter((x) => x !== speakerId),
      );
      return mustFind(db, s.id);
    });
    res.json(session);
  });

  return router;
}
