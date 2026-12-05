import { randomUUID } from "node:crypto";
import express from "express";
import { and, asc, eq, gt, gte, inArray, lt, ne, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { rooms, sessions, speakers } from "../db/schema.ts";
import { LEVELS, STATUSES, TRACKS } from "../shared/constants.ts";
import { sessionCreate, sessionPatch } from "../shared/sessions.ts";
import {
  badRequest,
  conflict,
  firstIssue,
  notFound,
  paging,
  parseBody,
  queryList,
  queryString,
  zonedQuery,
} from "./http.ts";
import { toSession } from "./serialize.ts";

type SessionRow = typeof sessions.$inferSelect;

const MAX_SPEAKERS = 4;

async function findSession(tx: Tx, id: string): Promise<SessionRow> {
  const [row] = await tx.select().from(sessions).where(eq(sessions.id, id));
  if (!row) throw notFound("Session not found");
  return row;
}

async function assertRoomAndSpeakersExist(tx: Tx, roomId: string, speakerIds: string[]) {
  const [room] = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw badRequest("Unknown room");
  if (speakerIds.length === 0) return;
  const found = await tx.select({ id: speakers.id }).from(speakers).where(inArray(speakers.id, speakerIds));
  const known = new Set(found.map((f) => f.id));
  const missing = speakerIds.find((id) => !known.has(id));
  if (missing !== undefined) throw badRequest(`Unknown speaker: ${missing}`);
}

/**
 * Returns a message when the slot clashes with a live (not cancelled) session in the same room,
 * or with one that shares a speaker. Touching sessions (one ends as the other starts) do not clash.
 */
async function findClash(
  tx: Tx,
  slot: { exceptId?: string; roomId: string; speakerIds: string[]; startsAt: Date; endsAt: Date },
): Promise<string | null> {
  const overlapping = await tx
    .select()
    .from(sessions)
    .where(
      and(
        ne(sessions.status, "cancelled"),
        lt(sessions.startsAt, slot.endsAt),
        gt(sessions.endsAt, slot.startsAt),
      ),
    );
  for (const other of overlapping) {
    if (other.id === slot.exceptId) continue;
    if (other.roomId === slot.roomId) return `The room is already booked at that time by "${other.title}"`;
    if (other.speakerIds.some((id) => slot.speakerIds.includes(id))) {
      return `A speaker is already in "${other.title}" at that time`;
    }
  }
  return null;
}

async function assertNoClash(tx: Tx, slot: Parameters<typeof findClash>[1]) {
  const clash = await findClash(tx, slot);
  if (clash) throw conflict(clash);
}

function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function speakerContains(id: string): SQL {
  return sql`${sessions.speakerIds} @> ARRAY[${id}]::text[]`;
}

function trackContains(track: string): SQL {
  return sql`${sessions.tracks} @> ARRAY[${track}]::text[]`;
}

export function sessionsRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const { limit, offset } = paging(query);
    const conditions: SQL[] = [];

    const words = (queryString(query.q) ?? "").split(/\s+/).filter(Boolean);
    for (const word of words) {
      const pattern = `%${escapeLike(word)}%`;
      conditions.push(sql`(${sessions.title} ILIKE ${pattern} OR ${sessions.abstract} ILIKE ${pattern})`);
    }
    const roomId = queryString(query.roomId);
    if (roomId) conditions.push(eq(sessions.roomId, roomId));
    for (const id of queryList(query.speakerIds)) conditions.push(speakerContains(id));
    for (const track of queryList(query.tracks)) {
      if (!(TRACKS as readonly string[]).includes(track)) throw badRequest(`Unknown track: ${track}`);
      conditions.push(trackContains(track));
    }
    const level = queryString(query.level);
    if (level !== undefined) {
      if (!(LEVELS as readonly string[]).includes(level)) throw badRequest(`Unknown level: ${level}`);
      conditions.push(eq(sessions.level, level));
    }
    const status = queryString(query.status);
    if (status !== undefined) {
      if (!(STATUSES as readonly string[]).includes(status)) throw badRequest(`Unknown status: ${status}`);
      conditions.push(eq(sessions.status, status));
    }
    const gteRaw = queryString(query["startsAt.gte"]);
    if (gteRaw !== undefined) conditions.push(gte(sessions.startsAt, zonedQuery("startsAt.gte", gteRaw)));
    const ltRaw = queryString(query["startsAt.lt"]);
    if (ltRaw !== undefined) conditions.push(lt(sessions.startsAt, zonedQuery("startsAt.lt", ltRaw)));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const result = await db.transaction(async (tx) => {
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(sessions).where(where);
      const rows = await tx
        .select()
        .from(sessions)
        .where(where)
        .orderBy(asc(sessions.startsAt), asc(sessions.id))
        .limit(limit)
        .offset(offset);
      return { items: rows.map(toSession), total };
    });
    res.json(result);
  });

  router.post("/", async (req, res) => {
    const input = parseBody(sessionCreate, req.body);
    const created = await db.transaction(async (tx) => {
      await assertRoomAndSpeakersExist(tx, input.roomId, input.speakerIds);
      const startsAt = new Date(input.startsAt);
      const endsAt = new Date(input.endsAt);
      await assertNoClash(tx, { roomId: input.roomId, speakerIds: input.speakerIds, startsAt, endsAt });
      const [row] = await tx
        .insert(sessions)
        .values({
          id: randomUUID(),
          title: input.title,
          abstract: input.abstract || null,
          roomId: input.roomId,
          startsAt,
          endsAt,
          level: input.level,
          tracks: input.tracks,
          speakerIds: input.speakerIds,
          status: "draft",
        })
        .returning();
      return toSession(row);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    const row = await db.transaction((tx) => findSession(tx, req.params.id));
    res.json(toSession(row));
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const patch = parseBody(sessionPatch, req.body);
    const updated = await db.transaction(async (tx) => {
      const current = await findSession(tx, id);
      if (current.status === "cancelled") {
        throw conflict("A cancelled session can't be changed until it is reopened");
      }
      const shown = toSession(current);
      const merged = sessionCreate.safeParse({
        title: shown.title,
        abstract: shown.abstract,
        roomId: shown.roomId,
        startsAt: shown.startsAt,
        endsAt: shown.endsAt,
        level: shown.level,
        tracks: shown.tracks,
        speakerIds: shown.speakerIds,
        ...patch,
      });
      if (!merged.success) throw badRequest(firstIssue(merged.error));
      const data = merged.data;
      if (current.status === "published" && !(data.abstract ?? "").trim()) {
        throw conflict("A published session needs an abstract");
      }
      await assertRoomAndSpeakersExist(tx, data.roomId, data.speakerIds);
      const startsAt = new Date(data.startsAt);
      const endsAt = new Date(data.endsAt);
      await assertNoClash(tx, {
        exceptId: id,
        roomId: data.roomId,
        speakerIds: data.speakerIds,
        startsAt,
        endsAt,
      });
      const [row] = await tx
        .update(sessions)
        .set({
          title: data.title,
          abstract: data.abstract || null,
          roomId: data.roomId,
          startsAt,
          endsAt,
          level: data.level,
          tracks: data.tracks,
          speakerIds: data.speakerIds,
        })
        .where(eq(sessions.id, id))
        .returning();
      return toSession(row);
    });
    res.json(updated);
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await db.transaction(async (tx) => {
      await findSession(tx, id);
      await tx.delete(sessions).where(eq(sessions.id, id));
    });
    res.status(204).end();
  });

  // Moves: draft -> published, draft|published -> cancelled, cancelled -> draft.
  router.post("/:id/publish", async (req, res) => {
    const id = req.params.id;
    const row = await db.transaction(async (tx) => {
      const current = await findSession(tx, id);
      if (current.status !== "draft") throw conflict(`Only a draft can be published; this one is ${current.status}`);
      if (!(current.abstract ?? "").trim()) throw conflict("A session needs an abstract before it is published");
      const [updated] = await tx
        .update(sessions)
        .set({ status: "published" })
        .where(eq(sessions.id, id))
        .returning();
      return updated;
    });
    res.json(toSession(row));
  });

  router.post("/:id/cancel", async (req, res) => {
    const id = req.params.id;
    const row = await db.transaction(async (tx) => {
      const current = await findSession(tx, id);
      if (current.status === "cancelled") throw conflict("This session is already cancelled");
      const [updated] = await tx
        .update(sessions)
        .set({ status: "cancelled" })
        .where(eq(sessions.id, id))
        .returning();
      return updated;
    });
    res.json(toSession(row));
  });

  router.post("/:id/reopen", async (req, res) => {
    const id = req.params.id;
    const row = await db.transaction(async (tx) => {
      const current = await findSession(tx, id);
      if (current.status !== "cancelled") throw conflict("Only a cancelled session can be reopened");
      await assertNoClash(tx, {
        exceptId: id,
        roomId: current.roomId,
        speakerIds: current.speakerIds,
        startsAt: current.startsAt,
        endsAt: current.endsAt,
      });
      const [updated] = await tx
        .update(sessions)
        .set({ status: "draft" })
        .where(eq(sessions.id, id))
        .returning();
      return updated;
    });
    res.json(toSession(row));
  });

  // One speaker at a time.
  router.put("/:id/speakers/:speakerId", async (req, res) => {
    const { id, speakerId } = req.params;
    const row = await db.transaction(async (tx) => {
      const current = await findSession(tx, id);
      const [speaker] = await tx.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, speakerId));
      if (!speaker) throw notFound("Speaker not found");
      if (current.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
      if (current.speakerIds.includes(speakerId)) return current;
      if (current.speakerIds.length >= MAX_SPEAKERS) throw conflict("A session has at most four speakers");
      const speakerIds = [...current.speakerIds, speakerId];
      await assertNoClash(tx, {
        exceptId: id,
        roomId: current.roomId,
        speakerIds: [speakerId],
        startsAt: current.startsAt,
        endsAt: current.endsAt,
      });
      const [updated] = await tx.update(sessions).set({ speakerIds }).where(eq(sessions.id, id)).returning();
      return updated;
    });
    res.json(toSession(row));
  });

  router.delete("/:id/speakers/:speakerId", async (req, res) => {
    const { id, speakerId } = req.params;
    const row = await db.transaction(async (tx) => {
      const current = await findSession(tx, id);
      const [speaker] = await tx.select({ id: speakers.id }).from(speakers).where(eq(speakers.id, speakerId));
      if (!speaker) throw notFound("Speaker not found");
      if (current.status === "cancelled") throw conflict("A cancelled session can't be changed until it is reopened");
      if (!current.speakerIds.includes(speakerId)) return current;
      if (current.speakerIds.length <= 1) throw conflict("A session needs at least one speaker");
      const speakerIds = current.speakerIds.filter((x) => x !== speakerId);
      const [updated] = await tx.update(sessions).set({ speakerIds }).where(eq(sessions.id, id)).returning();
      return updated;
    });
    res.json(toSession(row));
  });

  return router;
}
