import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, arrayContains, asc, eq, gte, ilike, inArray, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { rooms, sessionSpeakers, sessions, speakers, type SessionRow } from "../db/schema.ts";
import {
  LEVELS,
  STATUSES,
  TRACKS,
  dateTime,
  sessionCreateSchema,
  sessionUpdateSchema,
  timeProblem,
  type Level,
  type Session,
  type Status,
  type Track,
} from "../shared/sessions.ts";
import { badRequest, conflict, iso, notFound, parseBody } from "./http.ts";
import type { Ctx } from "./context.ts";

function toJson(row: SessionRow, speakerIds: string[]): Session {
  return {
    id: row.id,
    title: row.title,
    abstract: row.abstract ?? null,
    roomId: row.roomId,
    startsAt: iso(row.startsAt),
    endsAt: iso(row.endsAt),
    level: row.level as Level,
    tracks: row.tracks as Track[],
    speakerIds,
    status: row.status as Status,
  };
}

const order = [asc(sessions.startsAt), asc(sessions.endsAt), asc(sessions.title), asc(sessions.id)];

async function attachSpeakers(ctx: Ctx, rows: SessionRow[]): Promise<Session[]> {
  if (rows.length === 0) return [];
  const links = await ctx.db
    .select()
    .from(sessionSpeakers)
    .where(inArray(sessionSpeakers.sessionId, rows.map((r) => r.id)))
    .orderBy(asc(sessionSpeakers.position));
  const bySession = new Map<string, string[]>();
  for (const l of links) {
    const list = bySession.get(l.sessionId) ?? [];
    list.push(l.speakerId);
    bySession.set(l.sessionId, list);
  }
  return rows.map((r) => toJson(r, bySession.get(r.id) ?? []));
}

export async function loadSessions(ctx: Ctx, ids: string[]): Promise<Session[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.db.select().from(sessions).where(inArray(sessions.id, ids)).orderBy(...order);
  return attachSpeakers(ctx, rows);
}

export async function getSession(ctx: Ctx, id: string): Promise<Session> {
  const [row] = await ctx.db.select().from(sessions).where(eq(sessions.id, id));
  if (!row) throw notFound(`Session ${id} not found`);
  const [out] = await attachSpeakers(ctx, [row]);
  return out!;
}

async function assertRoomExists(ctx: Ctx, roomId: string) {
  const [room] = await ctx.db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw badRequest(`roomId: unknown room ${roomId}`);
}

async function assertSpeakersExist(ctx: Ctx, ids: string[]) {
  const found = await ctx.db.select({ id: speakers.id }).from(speakers).where(inArray(speakers.id, ids));
  const known = new Set(found.map((f) => f.id));
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) throw badRequest(`speakerIds: unknown speaker ${missing.join(", ")}`);
}

interface Slot {
  excludeId?: string;
  roomId: string;
  startsAt: Date;
  endsAt: Date;
  speakerIds: string[];
}

/** Refuses a slot that overlaps another live session in the same room or for any of its speakers. */
async function assertNoClash(ctx: Ctx, slot: Slot) {
  const overlap = and(
    ne(sessions.status, "cancelled"),
    lt(sessions.startsAt, slot.endsAt),
    sql`${sessions.endsAt} > ${slot.startsAt.toISOString()}`,
    slot.excludeId ? ne(sessions.id, slot.excludeId) : undefined,
  );
  const [roomHit] = await ctx.db
    .select({ title: sessions.title, startsAt: sessions.startsAt, endsAt: sessions.endsAt, room: rooms.name })
    .from(sessions)
    .innerJoin(rooms, eq(rooms.id, sessions.roomId))
    .where(and(overlap, eq(sessions.roomId, slot.roomId)))
    .orderBy(...order)
    .limit(1);
  if (roomHit) {
    throw conflict(
      `Room ${roomHit.room} already hosts "${roomHit.title}" from ${iso(roomHit.startsAt)} to ${iso(roomHit.endsAt)}`,
    );
  }
  if (slot.speakerIds.length === 0) return;
  const [speakerHit] = await ctx.db
    .select({ title: sessions.title, startsAt: sessions.startsAt, endsAt: sessions.endsAt, name: speakers.fullName })
    .from(sessions)
    .innerJoin(sessionSpeakers, eq(sessionSpeakers.sessionId, sessions.id))
    .innerJoin(speakers, eq(speakers.id, sessionSpeakers.speakerId))
    .where(and(overlap, inArray(sessionSpeakers.speakerId, slot.speakerIds)))
    .orderBy(...order)
    .limit(1);
  if (speakerHit) {
    throw conflict(
      `${speakerHit.name} is already in "${speakerHit.title}" from ${iso(speakerHit.startsAt)} to ${iso(speakerHit.endsAt)}`,
    );
  }
}

async function replaceSpeakers(ctx: Ctx, sessionId: string, speakerIds: string[]) {
  await ctx.db.delete(sessionSpeakers).where(eq(sessionSpeakers.sessionId, sessionId));
  if (speakerIds.length) {
    await ctx.db
      .insert(sessionSpeakers)
      .values(speakerIds.map((speakerId, position) => ({ sessionId, speakerId, position })));
  }
}

function queryValues(req: Request, key: string): string[] {
  const v = req.query[key];
  if (v === undefined) return [];
  const list = Array.isArray(v) ? v : [v];
  return list.filter((x): x is string => typeof x === "string" && x !== "");
}

function queryOne(req: Request, key: string): string | undefined {
  const v = queryValues(req, key);
  return v.length ? v[v.length - 1] : undefined;
}

function queryTime(req: Request, key: string): Date | undefined {
  // A "+" in an unencoded query string arrives as a space.
  const raw = queryOne(req, key)?.trim().replace(/ (\d\d:?\d\d)$/, "+$1");
  if (raw === undefined) return undefined;
  if (!dateTime.safeParse(raw).success) throw badRequest(`${key}: must be a date-time with a zone`);
  return new Date(raw);
}

function queryInt(req: Request, key: string, def: number, min: number, max: number): number {
  const raw = queryOne(req, key);
  if (raw === undefined) return def;
  if (!/^\d+$/.test(raw)) throw badRequest(`${key}: must be a whole number`);
  const n = Number(raw);
  if (n < min || n > max) throw badRequest(`${key}: must be between ${min} and ${max}`);
  return n;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function sessionsRouter(ctx: Ctx) {
  const r = Router();

  r.get("/", async (req, res) => {
    const conds: (SQL | undefined)[] = [];
    const q = queryValues(req, "q").join(" ");
    for (const word of q.split(/\s+/).filter(Boolean)) {
      const pattern = `%${escapeLike(word)}%`;
      conds.push(or(ilike(sessions.title, pattern), ilike(sql`coalesce(${sessions.abstract}, '')`, pattern)));
    }
    const roomIds = queryValues(req, "roomId");
    if (roomIds.length) conds.push(inArray(sessions.roomId, roomIds));
    for (const speakerId of queryValues(req, "speakerIds")) {
      conds.push(
        inArray(
          sessions.id,
          ctx.db
            .select({ id: sessionSpeakers.sessionId })
            .from(sessionSpeakers)
            .where(eq(sessionSpeakers.speakerId, speakerId)),
        ),
      );
    }
    const tracks = queryValues(req, "tracks").flatMap((t) => t.split(",")).filter(Boolean);
    for (const t of tracks) {
      if (!(TRACKS as readonly string[]).includes(t)) throw badRequest(`tracks: unknown track ${t}`);
    }
    if (tracks.length) conds.push(arrayContains(sessions.tracks, [...new Set(tracks)]));
    const levels = queryValues(req, "level");
    for (const l of levels) {
      if (!(LEVELS as readonly string[]).includes(l)) throw badRequest(`level: unknown level ${l}`);
    }
    if (levels.length) conds.push(inArray(sessions.level, levels));
    const statuses = queryValues(req, "status");
    for (const s of statuses) {
      if (!(STATUSES as readonly string[]).includes(s)) throw badRequest(`status: unknown status ${s}`);
    }
    if (statuses.length) conds.push(inArray(sessions.status, statuses));
    const from = queryTime(req, "startsAt.gte");
    if (from) conds.push(gte(sessions.startsAt, from));
    const to = queryTime(req, "startsAt.lt");
    if (to) conds.push(lt(sessions.startsAt, to));
    const limit = queryInt(req, "limit", 20, 1, 1000);
    const offset = queryInt(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);

    const where = and(...conds);
    const [count] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(sessions).where(where);
    const rows = await ctx.db
      .select()
      .from(sessions)
      .where(where)
      .orderBy(...order)
      .limit(limit)
      .offset(offset);
    res.json({ items: await attachSpeakers(ctx, rows), total: Number(count?.n ?? 0) });
  });

  r.post("/", async (req, res) => {
    const input = parseBody(sessionCreateSchema, req.body);
    const out = await ctx.lock.run(async () => {
      await assertRoomExists(ctx, input.roomId);
      await assertSpeakersExist(ctx, input.speakerIds);
      const startsAt = new Date(input.startsAt);
      const endsAt = new Date(input.endsAt);
      await assertNoClash(ctx, { roomId: input.roomId, startsAt, endsAt, speakerIds: input.speakerIds });
      const id = randomUUID();
      await ctx.db.insert(sessions).values({
        id,
        title: input.title,
        abstract: input.abstract ?? null,
        roomId: input.roomId,
        startsAt,
        endsAt,
        level: input.level,
        tracks: input.tracks,
        status: "draft",
      });
      await replaceSpeakers(ctx, id, input.speakerIds);
      return getSession(ctx, id);
    });
    res.status(201).json(out);
  });

  r.get("/:id", async (req, res) => {
    res.json(await getSession(ctx, req.params.id));
  });

  r.patch("/:id", async (req, res) => {
    const id = req.params.id;
    await getSession(ctx, id);
    const input = parseBody(sessionUpdateSchema, req.body);
    const out = await ctx.lock.run(async () => {
      const current = await getSession(ctx, id);
      const startsAt = input.startsAt ?? current.startsAt;
      const endsAt = input.endsAt ?? current.endsAt;
      const problem = timeProblem(startsAt, endsAt);
      if (problem) throw badRequest(`endsAt: ${problem}`);
      if (input.roomId !== undefined) await assertRoomExists(ctx, input.roomId);
      if (input.speakerIds !== undefined) await assertSpeakersExist(ctx, input.speakerIds);
      if (current.status === "cancelled") throw conflict("A cancelled session can't be changed; reopen it first");
      const abstract = input.abstract !== undefined ? input.abstract : current.abstract;
      if (current.status === "published" && !abstract) {
        throw conflict("A published session must keep its abstract");
      }
      const roomId = input.roomId ?? current.roomId;
      const speakerIds = input.speakerIds ?? current.speakerIds;
      await assertNoClash(ctx, {
        excludeId: id,
        roomId,
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
        speakerIds,
      });
      const patch: Partial<SessionRow> = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.abstract !== undefined) patch.abstract = input.abstract;
      if (input.roomId !== undefined) patch.roomId = input.roomId;
      if (input.startsAt !== undefined) patch.startsAt = new Date(input.startsAt);
      if (input.endsAt !== undefined) patch.endsAt = new Date(input.endsAt);
      if (input.level !== undefined) patch.level = input.level;
      if (input.tracks !== undefined) patch.tracks = input.tracks;
      if (Object.keys(patch).length) await ctx.db.update(sessions).set(patch).where(eq(sessions.id, id));
      if (input.speakerIds !== undefined) await replaceSpeakers(ctx, id, input.speakerIds);
      return getSession(ctx, id);
    });
    res.json(out);
  });

  r.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await ctx.lock.run(async () => {
      await getSession(ctx, id);
      await ctx.db.delete(sessions).where(eq(sessions.id, id));
    });
    res.status(204).end();
  });

  const setStatus = (id: string, status: Status) =>
    ctx.db.update(sessions).set({ status }).where(eq(sessions.id, id));

  r.post("/:id/publish", async (req, res) => {
    const id = req.params.id;
    const out = await ctx.lock.run(async () => {
      const s = await getSession(ctx, id);
      if (s.status === "published") throw conflict("The session is already published");
      if (s.status === "cancelled") throw conflict("A cancelled session can't be published; reopen it first");
      if (!s.abstract || !s.abstract.trim()) throw conflict("A session can't be published without an abstract");
      await setStatus(id, "published");
      return getSession(ctx, id);
    });
    res.json(out);
  });

  r.post("/:id/cancel", async (req, res) => {
    const id = req.params.id;
    const out = await ctx.lock.run(async () => {
      const s = await getSession(ctx, id);
      if (s.status === "cancelled") throw conflict("The session is already cancelled");
      await setStatus(id, "cancelled");
      return getSession(ctx, id);
    });
    res.json(out);
  });

  r.post("/:id/reopen", async (req, res) => {
    const id = req.params.id;
    const out = await ctx.lock.run(async () => {
      const s = await getSession(ctx, id);
      if (s.status !== "cancelled") throw conflict("Only a cancelled session can be reopened");
      if (s.speakerIds.length === 0) throw conflict("The session has no speakers left; it can't be reopened");
      await assertNoClash(ctx, {
        excludeId: id,
        roomId: s.roomId,
        startsAt: new Date(s.startsAt),
        endsAt: new Date(s.endsAt),
        speakerIds: s.speakerIds,
      });
      await setStatus(id, "draft");
      return getSession(ctx, id);
    });
    res.json(out);
  });

  async function findSpeaker(speakerId: string) {
    const [sp] = await ctx.db.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, speakerId));
    if (!sp) throw notFound(`Speaker ${speakerId} not found`);
  }

  r.put("/:id/speakers/:speakerId", async (req, res) => {
    const { id, speakerId } = req.params;
    const out = await ctx.lock.run(async () => {
      const s = await getSession(ctx, id);
      await findSpeaker(speakerId);
      if (s.speakerIds.includes(speakerId)) return s;
      if (s.status === "cancelled") throw conflict("A cancelled session can't be changed; reopen it first");
      if (s.speakerIds.length >= 4) throw conflict("A session can't have more than four speakers");
      await assertNoClash(ctx, {
        excludeId: id,
        roomId: s.roomId,
        startsAt: new Date(s.startsAt),
        endsAt: new Date(s.endsAt),
        speakerIds: [speakerId],
      });
      const [max] = await ctx.db
        .select({ p: sql<number>`coalesce(max(${sessionSpeakers.position}), -1)::int` })
        .from(sessionSpeakers)
        .where(eq(sessionSpeakers.sessionId, id));
      await ctx.db.insert(sessionSpeakers).values({ sessionId: id, speakerId, position: Number(max?.p ?? -1) + 1 });
      return getSession(ctx, id);
    });
    res.json(out);
  });

  r.delete("/:id/speakers/:speakerId", async (req, res) => {
    const { id, speakerId } = req.params;
    const out = await ctx.lock.run(async () => {
      const s = await getSession(ctx, id);
      await findSpeaker(speakerId);
      if (!s.speakerIds.includes(speakerId)) return s;
      if (s.status === "cancelled") throw conflict("A cancelled session can't be changed; reopen it first");
      if (s.speakerIds.length <= 1) throw conflict("A session must keep at least one speaker");
      await ctx.db
        .delete(sessionSpeakers)
        .where(and(eq(sessionSpeakers.sessionId, id), eq(sessionSpeakers.speakerId, speakerId)));
      return getSession(ctx, id);
    });
    res.json(out);
  });

  return r;
}
