import { Router } from "express";
import { and, asc, count, eq, gte, ilike, inArray, lt, or, type SQL } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { rooms, sessionSpeakers, sessionTracks, sessions, speakers } from "../../db/schema.ts";
import { LEVELS, STATUSES, TRACKS } from "../../shared/constants.ts";
import { sessionInput, zonedDateTime } from "../../shared/sessions.ts";
import { HttpError, parseBody, serialize } from "../errors.ts";
import {
  assertNoClash,
  findSession,
  sessionDto,
  speakerIdsOf,
  writeLinks,
} from "../rules.ts";

const CLOSED = "A cancelled session can't be changed until it is reopened";

/** Query values as a list of strings; repeated keys arrive as arrays. */
function strings(value: unknown, name: string): string[] {
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return list.map((v) => {
    if (typeof v !== "string") throw new HttpError(400, `${name} must be text`);
    return v;
  });
}

function oneOf<T extends readonly string[]>(values: string[], allowed: T, name: string): T[number][] {
  for (const v of values) {
    if (!(allowed as readonly string[]).includes(v)) throw new HttpError(400, `Unknown ${name}: ${v}`);
  }
  return values as T[number][];
}

function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function requireObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "Body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

async function requireRoom(db: Db, roomId: string) {
  const [room] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw new HttpError(400, "roomId: unknown room");
}

async function requireSpeakers(db: Db, ids: string[]) {
  for (const id of ids) {
    const [s] = await db.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, id));
    if (!s) throw new HttpError(400, "speakerIds: unknown speaker");
  }
}

export function sessionsRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (req, res) => {
    const query = req.query;
    const conds: (SQL | undefined)[] = [];

    const words = strings(query.q, "q").join(" ").split(/\s+/).filter(Boolean);
    for (const w of words) {
      const pattern = `%${escapeLike(w)}%`;
      conds.push(or(ilike(sessions.title, pattern), ilike(sessions.abstract, pattern)));
    }

    const roomId = strings(query.roomId, "roomId");
    if (roomId.length) conds.push(eq(sessions.roomId, roomId[0]));

    for (const speakerId of strings(query.speakerIds, "speakerIds")) {
      conds.push(
        inArray(
          sessions.id,
          db.select({ id: sessionSpeakers.sessionId }).from(sessionSpeakers).where(eq(sessionSpeakers.speakerId, speakerId)),
        ),
      );
    }

    for (const track of oneOf(strings(query.tracks, "tracks"), TRACKS, "track")) {
      conds.push(
        inArray(
          sessions.id,
          db.select({ id: sessionTracks.sessionId }).from(sessionTracks).where(eq(sessionTracks.track, track)),
        ),
      );
    }

    const level = strings(query.level, "level");
    if (level.length) conds.push(eq(sessions.level, oneOf(level, LEVELS, "level")[0]));
    const status = strings(query.status, "status");
    if (status.length) conds.push(eq(sessions.status, oneOf(status, STATUSES, "status")[0]));

    const fromParam = strings(query["startsAt.gte"], "startsAt.gte");
    if (fromParam.length) {
      if (!zonedDateTime.safeParse(fromParam[0]).success) {
        throw new HttpError(400, "startsAt.gte must be a date-time with a zone");
      }
      conds.push(gte(sessions.startsAt, new Date(fromParam[0])));
    }
    const toParam = strings(query["startsAt.lt"], "startsAt.lt");
    if (toParam.length) {
      if (!zonedDateTime.safeParse(toParam[0]).success) {
        throw new HttpError(400, "startsAt.lt must be a date-time with a zone");
      }
      conds.push(lt(sessions.startsAt, new Date(toParam[0])));
    }

    const limit = query.limit === undefined ? 20 : Number(query.limit);
    const offset = query.offset === undefined ? 0 : Number(query.offset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(400, "limit must be 1 to 200");
    if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, "offset must be 0 or more");

    const where = and(...conds);
    const [{ n }] = await db.select({ n: count() }).from(sessions).where(where);
    const rows = await db
      .select()
      .from(sessions)
      .where(where)
      .orderBy(asc(sessions.startsAt), asc(sessions.id))
      .limit(limit)
      .offset(offset);
    const items = [];
    for (const row of rows) items.push(await sessionDto(db, row));
    res.json({ items, total: Number(n) });
  });

  r.post(
    "/",
    (req, res, next) =>
      void serialize(async () => {
        const input = parseBody(sessionInput, req.body);
        await requireRoom(db, input.roomId);
        await requireSpeakers(db, input.speakerIds);
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        await assertNoClash(db, { roomId: input.roomId, startsAt, endsAt, speakerIds: input.speakerIds });
        const [row] = await db
          .insert(sessions)
          .values({
            title: input.title,
            abstract: input.abstract ?? null,
            roomId: input.roomId,
            startsAt,
            endsAt,
            level: input.level,
            status: "draft",
          })
          .returning();
        await writeLinks(db, row.id, input.tracks, input.speakerIds);
        res.status(201).json(await sessionDto(db, row));
      }).catch(next),
  );

  r.get("/:id", async (req, res) => {
    res.json(await sessionDto(db, await findSession(db, req.params.id)));
  });

  r.patch(
    "/:id",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        const body = requireObject(req.body);
        const dto = await sessionDto(db, current);
        const input = parseBody(sessionInput, {
          title: dto.title,
          abstract: dto.abstract,
          roomId: dto.roomId,
          startsAt: dto.startsAt,
          endsAt: dto.endsAt,
          level: dto.level,
          tracks: dto.tracks,
          speakerIds: dto.speakerIds,
          ...body,
        });
        if (current.status === "cancelled") throw new HttpError(409, CLOSED);
        await requireRoom(db, input.roomId);
        await requireSpeakers(db, input.speakerIds);
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        await assertNoClash(db, { excludeId: current.id, roomId: input.roomId, startsAt, endsAt, speakerIds: input.speakerIds });
        const [row] = await db
          .update(sessions)
          .set({
            title: input.title,
            abstract: input.abstract ?? null,
            roomId: input.roomId,
            startsAt,
            endsAt,
            level: input.level,
          })
          .where(eq(sessions.id, current.id))
          .returning();
        await writeLinks(db, current.id, input.tracks, input.speakerIds);
        res.json(await sessionDto(db, row));
      }).catch(next),
  );

  r.delete(
    "/:id",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        await db.delete(sessions).where(eq(sessions.id, current.id));
        res.status(204).end();
      }).catch(next),
  );

  r.post(
    "/:id/publish",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        if (current.status !== "draft") throw new HttpError(409, "Only a draft can be published");
        if (!current.abstract?.trim()) throw new HttpError(409, "A session needs an abstract before it is published");
        const [row] = await db
          .update(sessions)
          .set({ status: "published" })
          .where(eq(sessions.id, current.id))
          .returning();
        res.json(await sessionDto(db, row));
      }).catch(next),
  );

  r.post(
    "/:id/cancel",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        if (current.status === "cancelled") throw new HttpError(409, "The session is already cancelled");
        const [row] = await db
          .update(sessions)
          .set({ status: "cancelled" })
          .where(eq(sessions.id, current.id))
          .returning();
        res.json(await sessionDto(db, row));
      }).catch(next),
  );

  r.post(
    "/:id/reopen",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        if (current.status !== "cancelled") throw new HttpError(409, "Only a cancelled session can be reopened");
        await assertNoClash(db, {
          excludeId: current.id,
          roomId: current.roomId,
          startsAt: current.startsAt,
          endsAt: current.endsAt,
          speakerIds: await speakerIdsOf(db, current.id),
        });
        const [row] = await db
          .update(sessions)
          .set({ status: "draft" })
          .where(eq(sessions.id, current.id))
          .returning();
        res.json(await sessionDto(db, row));
      }).catch(next),
  );

  r.put(
    "/:id/speakers/:speakerId",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        const [speaker] = await db.select().from(speakers).where(eq(speakers.id, req.params.speakerId));
        if (!speaker) throw new HttpError(404, "Speaker not found");
        if (current.status === "cancelled") throw new HttpError(409, CLOSED);
        const ids = await speakerIdsOf(db, current.id);
        if (!ids.includes(speaker.id)) {
          if (ids.length >= 4) throw new HttpError(409, "A session can have at most four speakers");
          await assertNoClash(db, {
            excludeId: current.id,
            roomId: current.roomId,
            startsAt: current.startsAt,
            endsAt: current.endsAt,
            speakerIds: [speaker.id],
          });
          await db.insert(sessionSpeakers).values({ sessionId: current.id, speakerId: speaker.id, position: ids.length });
        }
        res.json(await sessionDto(db, current));
      }).catch(next),
  );

  r.delete(
    "/:id/speakers/:speakerId",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSession(db, req.params.id);
        const [speaker] = await db.select().from(speakers).where(eq(speakers.id, req.params.speakerId));
        if (!speaker) throw new HttpError(404, "Speaker not found");
        if (current.status === "cancelled") throw new HttpError(409, CLOSED);
        const ids = await speakerIdsOf(db, current.id);
        if (ids.includes(speaker.id)) {
          if (ids.length === 1) throw new HttpError(409, "A session needs at least one speaker");
          await db
            .delete(sessionSpeakers)
            .where(and(eq(sessionSpeakers.sessionId, current.id), eq(sessionSpeakers.speakerId, speaker.id)));
        }
        res.json(await sessionDto(db, current));
      }).catch(next),
  );

  return r;
}
