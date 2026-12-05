import { Router, type Request } from "express";
import { and, arrayContains, asc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { sessionSpeakers, sessions, speakers } from "../db/schema.ts";
import {
  LEVELS,
  MAX_SPEAKERS,
  STATUSES,
  TRACKS,
  checkTimes,
  sessionCreateSchema,
  sessionPatchSchema,
  type Page,
  type Session,
} from "../shared/sessions.ts";
import { badRequest, conflict, exclusive, notFound, parseBody } from "./http.ts";
import {
  assertNoClash,
  loadSession,
  loadSessionRow,
  roomExists,
  serialize,
  setSpeakers,
  speakerIdsBySession,
  unknownSpeakers,
  type Exec,
} from "./sessionStore.ts";

function list(value: unknown): string[] {
  if (value === undefined) return [];
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap((v) => (typeof v === "string" ? v.split(",") : [])).map((v) => v.trim()).filter(Boolean);
}

function single(req: Request, name: string): string | undefined {
  const value = (req.query as Record<string, unknown>)[name];
  if (value === undefined) return undefined;
  const v = Array.isArray(value) ? value[value.length - 1] : value;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

const zoned = z.iso.datetime({ offset: true, local: false });
function instant(req: Request, name: string): Date | undefined {
  const v = single(req, name);
  if (v === undefined) return undefined;
  if (!zoned.safeParse(v).success) throw badRequest(`${name} must be a date-time with a zone`);
  return new Date(v);
}

function whole(req: Request, name: string, fallback: number, min: number, max: number): number {
  const v = single(req, name);
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v)) throw badRequest(`${name} must be a whole number`);
  const n = Number(v);
  if (n < min) throw badRequest(`${name} must be at least ${min}`);
  return Math.min(n, max);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The WHERE clause for GET /sessions. */
export function sessionFilters(req: Request): SQL | undefined {
  const query = req.query as Record<string, unknown>;
  const where: (SQL | undefined)[] = [];

  const q = single(req, "q");
  if (q) {
    for (const word of q.split(/\s+/).filter(Boolean)) {
      const pattern = `%${escapeLike(word)}%`;
      where.push(or(ilike(sessions.title, pattern), ilike(sessions.abstract, pattern)));
    }
  }
  const roomId = single(req, "roomId");
  if (roomId) where.push(eq(sessions.roomId, roomId));

  for (const speakerId of list(query.speakerIds ?? query.speakerId)) {
    where.push(
      sql`exists (select 1 from ${sessionSpeakers} where ${sessionSpeakers.sessionId} = ${sessions.id} and ${sessionSpeakers.speakerId} = ${speakerId})`,
    );
  }

  const tracks = list(query.tracks);
  for (const t of tracks) {
    if (!(TRACKS as readonly string[]).includes(t)) throw badRequest(`Unknown track "${t}"; use ${TRACKS.join(", ")}`);
  }
  if (tracks.length) where.push(arrayContains(sessions.tracks, [...new Set(tracks)]));

  const level = single(req, "level");
  if (level) {
    if (!(LEVELS as readonly string[]).includes(level)) throw badRequest(`level must be one of ${LEVELS.join(", ")}`);
    where.push(eq(sessions.level, level));
  }
  const status = single(req, "status");
  if (status) {
    if (!(STATUSES as readonly string[]).includes(status))
      throw badRequest(`status must be one of ${STATUSES.join(", ")}`);
    where.push(eq(sessions.status, status));
  }
  const from = instant(req, "startsAt.gte");
  if (from) where.push(gte(sessions.startsAt, from));
  const to = instant(req, "startsAt.lt");
  if (to) where.push(lt(sessions.startsAt, to));

  return and(...where);
}

export async function listSessions(db: Exec, where: SQL | undefined, limit: number, offset: number): Promise<Page<Session>> {
  const rows = await db
    .select()
    .from(sessions)
    .where(where)
    .orderBy(asc(sessions.startsAt), asc(sessions.title), asc(sessions.id))
    .limit(limit)
    .offset(offset);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(sessions).where(where);
  return { items: await serialize(db, rows), total };
}

export function sessionsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const where = sessionFilters(req);
    const limit = whole(req, "limit", 20, 1, 1000);
    const offset = whole(req, "offset", 0, 0, Number.MAX_SAFE_INTEGER);
    res.json(await listSessions(db, where, limit, offset));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(sessionCreateSchema, req.body);
    const created = await exclusive(() =>
      db.transaction(async (tx) => {
        if (!(await roomExists(tx, input.roomId))) throw badRequest(`roomId: room ${input.roomId} does not exist`);
        const missing = await unknownSpeakers(tx, input.speakerIds);
        if (missing.length) throw badRequest(`speakerIds: speaker ${missing.join(", ")} does not exist`);
        const id = randomUUID();
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        await assertNoClash(tx, { id: null, roomId: input.roomId, startsAt, endsAt, speakerIds: input.speakerIds });
        await tx.insert(sessions).values({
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
        await setSpeakers(tx, id, input.speakerIds);
        return loadSession(tx, id);
      }),
    );
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    res.json(await loadSession(db, req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const updated = await exclusive(() =>
      db.transaction(async (tx) => {
        const row = await loadSessionRow(tx, req.params.id);
        const input = parseBody(sessionPatchSchema, req.body);
        if (row.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
        if (input.roomId !== undefined && !(await roomExists(tx, input.roomId)))
          throw badRequest(`roomId: room ${input.roomId} does not exist`);
        if (input.speakerIds !== undefined) {
          const missing = await unknownSpeakers(tx, input.speakerIds);
          if (missing.length) throw badRequest(`speakerIds: speaker ${missing.join(", ")} does not exist`);
        }
        const currentSpeakers = (await speakerIdsBySession(tx, [row.id])).get(row.id) ?? [];
        const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : row.startsAt;
        const endsAt = input.endsAt !== undefined ? new Date(input.endsAt) : row.endsAt;
        const timeProblem = checkTimes(startsAt, endsAt);
        if (timeProblem) throw badRequest(timeProblem);
        const abstract = input.abstract !== undefined ? input.abstract : row.abstract;
        if (row.status === "published" && !abstract)
          throw conflict("A published session must keep its abstract");
        const roomId = input.roomId ?? row.roomId;
        const speakerIds = input.speakerIds ?? currentSpeakers;
        await assertNoClash(tx, { id: row.id, roomId, startsAt, endsAt, speakerIds });
        await tx
          .update(sessions)
          .set({
            title: input.title ?? row.title,
            abstract,
            roomId,
            startsAt,
            endsAt,
            level: input.level ?? row.level,
            tracks: input.tracks ?? row.tracks,
          })
          .where(eq(sessions.id, row.id));
        if (input.speakerIds !== undefined) await setSpeakers(tx, row.id, speakerIds);
        return loadSession(tx, row.id);
      }),
    );
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    await exclusive(async () => {
      const row = await loadSessionRow(db, req.params.id);
      await db.delete(sessions).where(eq(sessions.id, row.id));
    });
    res.status(204).end();
  });

  // Moves: publish, cancel, reopen.
  router.post("/:id/publish", async (req, res) => {
    const session = await exclusive(async () => {
      const row = await loadSessionRow(db, req.params.id);
      if (row.status === "cancelled") throw conflict("A cancelled session can't be published; reopen it first");
      if (row.status === "published") throw conflict("This session is already published");
      if (!row.abstract || !row.abstract.trim()) throw conflict("A session can't be published without an abstract");
      await db.update(sessions).set({ status: "published" }).where(eq(sessions.id, row.id));
      return loadSession(db, row.id);
    });
    res.json(session);
  });

  router.post("/:id/cancel", async (req, res) => {
    const session = await exclusive(async () => {
      const row = await loadSessionRow(db, req.params.id);
      if (row.status === "cancelled") throw conflict("This session is already cancelled");
      await db.update(sessions).set({ status: "cancelled" }).where(eq(sessions.id, row.id));
      return loadSession(db, row.id);
    });
    res.json(session);
  });

  router.post("/:id/reopen", async (req, res) => {
    const session = await exclusive(async () => {
      const row = await loadSessionRow(db, req.params.id);
      if (row.status !== "cancelled") throw conflict("Only a cancelled session can be reopened");
      const speakerIds = (await speakerIdsBySession(db, [row.id])).get(row.id) ?? [];
      if (speakerIds.length === 0) throw conflict("This session has no speakers left; it can't be reopened");
      await assertNoClash(db, { id: row.id, roomId: row.roomId, startsAt: row.startsAt, endsAt: row.endsAt, speakerIds });
      await db.update(sessions).set({ status: "draft" }).where(eq(sessions.id, row.id));
      return loadSession(db, row.id);
    });
    res.json(session);
  });

  // One speaker at a time.
  async function loadSpeakerOr404(tx: Exec, id: string) {
    const [speaker] = await tx.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, id));
    if (!speaker) throw notFound(`Speaker ${id} not found`);
  }

  router.put("/:id/speakers/:speakerId", async (req, res) => {
    const session = await exclusive(() =>
      db.transaction(async (tx) => {
        const row = await loadSessionRow(tx, req.params.id);
        await loadSpeakerOr404(tx, req.params.speakerId);
        const current = (await speakerIdsBySession(tx, [row.id])).get(row.id) ?? [];
        if (current.includes(req.params.speakerId)) return loadSession(tx, row.id);
        if (row.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
        if (current.length >= MAX_SPEAKERS) throw conflict(`A session can't have more than ${MAX_SPEAKERS} speakers`);
        await assertNoClash(tx, {
          id: row.id,
          roomId: row.roomId,
          startsAt: row.startsAt,
          endsAt: row.endsAt,
          speakerIds: [req.params.speakerId],
        });
        await setSpeakers(tx, row.id, [...current, req.params.speakerId]);
        return loadSession(tx, row.id);
      }),
    );
    res.json(session);
  });

  router.delete("/:id/speakers/:speakerId", async (req, res) => {
    const session = await exclusive(() =>
      db.transaction(async (tx) => {
        const row = await loadSessionRow(tx, req.params.id);
        await loadSpeakerOr404(tx, req.params.speakerId);
        const current = (await speakerIdsBySession(tx, [row.id])).get(row.id) ?? [];
        if (!current.includes(req.params.speakerId)) return loadSession(tx, row.id);
        if (row.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
        if (current.length <= 1) throw conflict("A session must keep at least one speaker");
        await setSpeakers(
          tx,
          row.id,
          current.filter((s) => s !== req.params.speakerId),
        );
        return loadSession(tx, row.id);
      }),
    );
    res.json(session);
  });

  return router;
}
