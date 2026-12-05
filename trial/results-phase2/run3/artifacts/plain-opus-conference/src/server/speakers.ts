import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { sessionSpeakers, sessions, speakers } from "../db/schema.ts";
import { speakerCreateSchema, speakerPatchSchema } from "../shared/speakers.ts";
import type { Speaker } from "../shared/speakers.ts";
import { conflict, notFound, parseBody, serial } from "./http.ts";
import { listSessions } from "./sessions.ts";

const sessionCount = sql<number>`(select count(*)::int from session_speakers ss join sessions s on s.id = ss.session_id where ss.speaker_id = ${speakers.id} and s.status <> 'cancelled')`;

async function selectSpeakers(db: DB, where?: SQL): Promise<Speaker[]> {
  const rows = await db
    .select({
      id: speakers.id,
      fullName: speakers.fullName,
      email: speakers.email,
      bio: speakers.bio,
      website: speakers.website,
      sessionCount,
    })
    .from(speakers)
    .where(where)
    .orderBy(asc(speakers.fullName), asc(speakers.id));
  return rows.map((r) => ({ ...r, sessionCount: Number(r.sessionCount) }));
}

export async function findSpeaker(db: DB, id: string): Promise<Speaker | undefined> {
  const [row] = await selectSpeakers(db, eq(speakers.id, id));
  return row;
}

async function assertEmailFree(db: DB, email: string, exceptId?: string) {
  const [taken] = await db
    .select({ id: speakers.id })
    .from(speakers)
    .where(and(sql`lower(${speakers.email}) = lower(${email})`, exceptId ? ne(speakers.id, exceptId) : undefined));
  if (taken) throw conflict(`The email ${email} is already used by another speaker`);
}

const blankToNull = (v: string | null | undefined) => (v === undefined ? undefined : v === null || v === "" ? null : v);

export function speakersRouter(db: DB) {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await selectSpeakers(db));
  });

  router.post("/", async (req, res) => {
    const speaker = await serial(async () => {
      const body = parseBody(speakerCreateSchema, req.body);
      await assertEmailFree(db, body.email);
      const id = randomUUID();
      await db.insert(speakers).values({
        id,
        fullName: body.fullName,
        email: body.email,
        bio: blankToNull(body.bio) ?? null,
        website: blankToNull(body.website) ?? null,
      });
      return findSpeaker(db, id);
    });
    res.status(201).json(speaker);
  });

  router.get("/:id", async (req, res) => {
    const speaker = await findSpeaker(db, req.params.id);
    if (!speaker) throw notFound("Speaker not found");
    res.json(speaker);
  });

  router.get("/:id/sessions", async (req, res) => {
    const speaker = await findSpeaker(db, req.params.id);
    if (!speaker) throw notFound("Speaker not found");
    const page = await listSessions(db, { speakerIds: [speaker.id], limit: 10000, offset: 0 });
    res.json(page.items);
  });

  router.patch("/:id", async (req, res) => {
    const speaker = await serial(async () => {
      const id = req.params.id;
      if (!(await findSpeaker(db, id))) throw notFound("Speaker not found");
      const body = parseBody(speakerPatchSchema, req.body);
      if (body.email !== undefined) await assertEmailFree(db, body.email, id);
      const set: Partial<typeof speakers.$inferInsert> = {};
      if (body.fullName !== undefined) set.fullName = body.fullName;
      if (body.email !== undefined) set.email = body.email;
      if (body.bio !== undefined) set.bio = blankToNull(body.bio);
      if (body.website !== undefined) set.website = blankToNull(body.website);
      if (Object.keys(set).length) await db.update(speakers).set(set).where(eq(speakers.id, id));
      return findSpeaker(db, id);
    });
    res.json(speaker);
  });

  router.delete("/:id", async (req, res) => {
    await serial(async () => {
      const id = req.params.id;
      if (!(await findSpeaker(db, id))) throw notFound("Speaker not found");
      const mine = await db
        .select({ sessionId: sessions.id, title: sessions.title, status: sessions.status })
        .from(sessionSpeakers)
        .innerJoin(sessions, eq(sessions.id, sessionSpeakers.sessionId))
        .where(eq(sessionSpeakers.speakerId, id));
      for (const s of mine) {
        if (s.status === "cancelled") continue;
        const [c] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(sessionSpeakers)
          .where(eq(sessionSpeakers.sessionId, s.sessionId));
        if (Number(c?.n ?? 0) <= 1) {
          throw conflict(`This speaker is the only speaker of "${s.title}"; add another speaker or cancel it first`);
        }
      }
      await db.delete(sessionSpeakers).where(eq(sessionSpeakers.speakerId, id));
      await db.delete(speakers).where(eq(speakers.id, id));
    });
    res.status(204).end();
  });

  return router;
}
