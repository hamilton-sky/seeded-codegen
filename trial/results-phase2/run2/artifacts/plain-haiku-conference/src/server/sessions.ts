import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { sessions } from "../db/schema.ts";
import {
  LEVELS,
  STATUSES,
  TRACKS,
  zonedDateTime,
  type Level,
  type SessionStatus,
  type Track,
} from "../shared/common.ts";
import { sessionCreateSchema, sessionUpdateSchema } from "../shared/sessions.ts";
import { badRequest, conflict, notFound, parseBody } from "./errors.ts";
import {
  blank,
  loadSessions,
  paginate,
  parsePaging,
  toSession,
  type SessionRow,
} from "./data.ts";
import {
  assertRefs,
  assertTimes,
  findClash,
  requireSpeaker,
} from "./rules.ts";
import { exclusive } from "./lock.ts";

interface Filter {
  words: string[];
  roomId?: string;
  speakerId?: string;
  tracks: Track[];
  level?: Level;
  status?: SessionStatus;
  from?: Date;
  to?: Date;
}

// One value of a query parameter that may be given once.
function one(value: unknown, name: string): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") throw badRequest(`${name} must be given once`);
  return value;
}

function parseFilter(query: Record<string, unknown>): Filter {
  const words = (one(query.q, "q") ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "");

  const rawTracks: unknown[] =
    query.tracks === undefined ? [] : Array.isArray(query.tracks) ? query.tracks : [query.tracks];
  const tracks: Track[] = [];
  for (const t of rawTracks) {
    if (typeof t !== "string" || !(TRACKS as readonly string[]).includes(t)) {
      throw badRequest(`tracks: unknown track ${String(t)}`);
    }
    tracks.push(t as Track);
  }

  const level = one(query.level, "level");
  if (level !== undefined && !(LEVELS as readonly string[]).includes(level)) {
    throw badRequest("level: unknown level");
  }
  const status = one(query.status, "status");
  if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) {
    throw badRequest("status: unknown status");
  }

  const from = one(query["startsAt.gte"], "startsAt.gte");
  const to = one(query["startsAt.lt"], "startsAt.lt");

  return {
    words,
    roomId: one(query.roomId, "roomId"),
    speakerId: one(query.speakerIds, "speakerIds"),
    tracks,
    level: level as Level | undefined,
    status: status as SessionStatus | undefined,
    from: from === undefined ? undefined : new Date(parseBody(zonedDateTime, from)),
    to: to === undefined ? undefined : new Date(parseBody(zonedDateTime, to)),
  };
}

function matches(s: SessionRow, f: Filter): boolean {
  if (f.roomId !== undefined && s.roomId !== f.roomId) return false;
  if (f.speakerId !== undefined && !s.speakerIds.includes(f.speakerId)) return false;
  if (f.tracks.some((t) => !s.tracks.includes(t))) return false;
  if (f.level !== undefined && s.level !== f.level) return false;
  if (f.status !== undefined && s.status !== f.status) return false;
  if (f.from !== undefined && s.startsAt.getTime() < f.from.getTime()) return false;
  if (f.to !== undefined && s.startsAt.getTime() >= f.to.getTime()) return false;
  const haystack = `${s.title}\n${s.abstract ?? ""}`.toLowerCase();
  return f.words.every((w) => haystack.includes(w));
}

function byStart(a: SessionRow, b: SessionRow): number {
  return a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id);
}

export function sessionsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const paging = parsePaging(req.query, 20);
    const filter = parseFilter(req.query);
    const matched = (await loadSessions(db)).filter((s) => matches(s, filter)).sort(byStart);
    res.json(paginate(matched.map(toSession), paging));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(sessionCreateSchema, req.body);
    const created = await exclusive(async () => {
      const startsAt = new Date(input.startsAt);
      const endsAt = new Date(input.endsAt);
      assertTimes(startsAt, endsAt);
      await assertRefs(db, input.roomId, input.speakerIds);
      const clash = findClash(await loadSessions(db), {
        id: null,
        roomId: input.roomId,
        speakerIds: input.speakerIds,
        startsAt,
        endsAt,
      });
      if (clash) throw conflict(clash);
      const [row] = await db
        .insert(sessions)
        .values({
          id: randomUUID(),
          title: input.title,
          abstract: blank(input.abstract),
          roomId: input.roomId,
          startsAt,
          endsAt,
          level: input.level,
          tracks: input.tracks,
          speakerIds: input.speakerIds,
          status: "draft",
        })
        .returning();
      return row;
    });
    res.status(201).json(toSession(created));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(sessions).where(eq(sessions.id, req.params.id));
    if (!row) throw notFound("session not found");
    res.json(toSession(row));
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const input = parseBody(sessionUpdateSchema, req.body);
    const updated = await exclusive(async () => {
      const all = await loadSessions(db);
      const current = all.find((s) => s.id === id);
      if (!current) throw notFound("session not found");
      if (current.status === "cancelled") {
        throw conflict("a cancelled session cannot be changed until it is reopened");
      }
      const next = {
        title: input.title ?? current.title,
        abstract: input.abstract === undefined ? current.abstract : blank(input.abstract),
        roomId: input.roomId ?? current.roomId,
        startsAt: input.startsAt === undefined ? current.startsAt : new Date(input.startsAt),
        endsAt: input.endsAt === undefined ? current.endsAt : new Date(input.endsAt),
        level: input.level ?? current.level,
        tracks: input.tracks ?? current.tracks,
        speakerIds: input.speakerIds ?? current.speakerIds,
      };
      assertTimes(next.startsAt, next.endsAt);
      await assertRefs(db, next.roomId, next.speakerIds);
      if (current.status === "published" && next.abstract === null) {
        throw conflict("a published session needs an abstract");
      }
      const clash = findClash(all, {
        id,
        roomId: next.roomId,
        speakerIds: next.speakerIds,
        startsAt: next.startsAt,
        endsAt: next.endsAt,
      });
      if (clash) throw conflict(clash);
      const [row] = await db.update(sessions).set(next).where(eq(sessions.id, id)).returning();
      return row;
    });
    res.json(toSession(updated));
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await exclusive(async () => {
      const [current] = await db.select().from(sessions).where(eq(sessions.id, id));
      if (!current) throw notFound("session not found");
      await db.delete(sessions).where(eq(sessions.id, id));
    });
    res.status(204).end();
  });

  // Moves: POST /sessions/<id>/<move>. `next` gives the new status or throws the refusal.
  const move = (
    action: "publish" | "cancel" | "reopen",
    next: (current: SessionRow, all: SessionRow[]) => SessionStatus,
  ) => {
    router.post(`/:id/${action}`, async (req, res) => {
      const id = req.params.id;
      const updated = await exclusive(async () => {
        const all = await loadSessions(db);
        const current = all.find((s) => s.id === id);
        if (!current) throw notFound("session not found");
        const status = next(current, all);
        const [row] = await db
          .update(sessions)
          .set({ status })
          .where(eq(sessions.id, id))
          .returning();
        return row;
      });
      res.json(toSession(updated));
    });
  };

  move("publish", (s) => {
    if (s.status !== "draft") throw conflict(`a ${s.status} session cannot be published`);
    if (!s.abstract || s.abstract.trim() === "") {
      throw conflict("a session needs an abstract before it is published");
    }
    return "published";
  });

  move("cancel", (s) => {
    if (s.status === "cancelled") throw conflict("the session is already cancelled");
    return "cancelled";
  });

  move("reopen", (s, all) => {
    if (s.status !== "cancelled") throw conflict("only a cancelled session can be reopened");
    if (s.speakerIds.length === 0) throw conflict("a session needs at least one speaker");
    const clash = findClash(all, {
      id: s.id,
      roomId: s.roomId,
      speakerIds: s.speakerIds,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
    });
    if (clash) throw conflict(clash);
    return "draft";
  });

  // One speaker at a time: PUT adds, DELETE removes. Both answer with the session.
  router.put("/:id/speakers/:speakerId", async (req, res) => {
    const { id, speakerId } = req.params;
    const updated = await exclusive(async () => {
      const all = await loadSessions(db);
      const current = all.find((s) => s.id === id);
      if (!current) throw notFound("session not found");
      await requireSpeaker(db, speakerId);
      if (current.status === "cancelled") {
        throw conflict("a cancelled session cannot be changed until it is reopened");
      }
      if (current.speakerIds.includes(speakerId)) return current;
      if (current.speakerIds.length >= 4) {
        throw conflict("a session has at most four speakers");
      }
      const clash = findClash(all, {
        id,
        roomId: current.roomId,
        speakerIds: [speakerId],
        startsAt: current.startsAt,
        endsAt: current.endsAt,
      });
      if (clash) throw conflict(clash);
      const [row] = await db
        .update(sessions)
        .set({ speakerIds: [...current.speakerIds, speakerId] })
        .where(eq(sessions.id, id))
        .returning();
      return row;
    });
    res.json(toSession(updated));
  });

  router.delete("/:id/speakers/:speakerId", async (req, res) => {
    const { id, speakerId } = req.params;
    const updated = await exclusive(async () => {
      const [current] = await db.select().from(sessions).where(eq(sessions.id, id));
      if (!current) throw notFound("session not found");
      await requireSpeaker(db, speakerId);
      if (current.status === "cancelled") {
        throw conflict("a cancelled session cannot be changed until it is reopened");
      }
      if (!current.speakerIds.includes(speakerId)) return current;
      if (current.speakerIds.length <= 1) {
        throw conflict("a session needs at least one speaker");
      }
      const [row] = await db
        .update(sessions)
        .set({ speakerIds: current.speakerIds.filter((x) => x !== speakerId) })
        .where(eq(sessions.id, id))
        .returning();
      return row;
    });
    res.json(toSession(updated));
  });

  return router;
}
