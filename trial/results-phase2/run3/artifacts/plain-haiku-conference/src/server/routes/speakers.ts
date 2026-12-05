import { Router } from "express";
import { and, asc, count, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { sessionSpeakers, sessions, speakers } from "../../db/schema.ts";
import { speakerInput } from "../../shared/speakers.ts";
import { HttpError, parseBody, serialize } from "../errors.ts";
import { sessionDto, speakerIdsOf } from "../rules.ts";

type SpeakerRow = typeof speakers.$inferSelect;

async function dto(db: Db, row: SpeakerRow) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(sessionSpeakers)
    .innerJoin(sessions, eq(sessions.id, sessionSpeakers.sessionId))
    .where(and(eq(sessionSpeakers.speakerId, row.id), ne(sessions.status, "cancelled")));
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    bio: row.bio ?? null,
    website: row.website ?? null,
    sessionCount: Number(n),
  };
}

async function findSpeaker(db: Db, id: string): Promise<SpeakerRow> {
  const [row] = await db.select().from(speakers).where(eq(speakers.id, id));
  if (!row) throw new HttpError(404, "Speaker not found");
  return row;
}

async function assertEmailFree(db: Db, email: string, selfId?: string) {
  const [taken] = await db
    .select({ id: speakers.id })
    .from(speakers)
    .where(and(eq(speakers.email, email), selfId ? ne(speakers.id, selfId) : undefined));
  if (taken) throw new HttpError(409, "A speaker with that email already exists");
}

export function speakersRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (_req, res) => {
    const rows = await db.select().from(speakers).orderBy(asc(speakers.fullName));
    res.json(await Promise.all(rows.map((row) => dto(db, row))));
  });

  r.post(
    "/",
    (req, res, next) =>
      void serialize(async () => {
        const input = parseBody(speakerInput, req.body);
        await assertEmailFree(db, input.email);
        const [row] = await db
          .insert(speakers)
          .values({ ...input, bio: input.bio ?? null, website: input.website ?? null })
          .returning();
        res.status(201).json(await dto(db, row));
      }).catch(next),
  );

  r.get("/:id", async (req, res) => {
    res.json(await dto(db, await findSpeaker(db, req.params.id)));
  });

  r.get("/:id/sessions", async (req, res) => {
    const speaker = await findSpeaker(db, req.params.id);
    const links = await db
      .select({ sessionId: sessionSpeakers.sessionId })
      .from(sessionSpeakers)
      .where(eq(sessionSpeakers.speakerId, speaker.id));
    const rows = links.length
      ? await db
          .select()
          .from(sessions)
          .where(inArray(sessions.id, links.map((l) => l.sessionId)))
          .orderBy(asc(sessions.startsAt), asc(sessions.id))
      : [];
    res.json(await Promise.all(rows.map((row) => sessionDto(db, row))));
  });

  r.patch(
    "/:id",
    (req, res, next) =>
      void serialize(async () => {
        const current = await findSpeaker(db, req.params.id);
        const body = req.body;
        if (typeof body !== "object" || body === null || Array.isArray(body)) {
          throw new HttpError(400, "Body must be a JSON object");
        }
        const input = parseBody(speakerInput, {
          fullName: current.fullName,
          email: current.email,
          bio: current.bio,
          website: current.website,
          ...body,
        });
        await assertEmailFree(db, input.email, current.id);
        const [row] = await db
          .update(speakers)
          .set({ ...input, bio: input.bio ?? null, website: input.website ?? null })
          .where(eq(speakers.id, current.id))
          .returning();
        res.json(await dto(db, row));
      }).catch(next),
  );

  r.delete(
    "/:id",
    (req, res, next) =>
      void serialize(async () => {
        const speaker = await findSpeaker(db, req.params.id);
        // Refuse if removing them would leave a live session with nobody on it.
        const links = await db
          .select({ sessionId: sessionSpeakers.sessionId })
          .from(sessionSpeakers)
          .where(eq(sessionSpeakers.speakerId, speaker.id));
        for (const link of links) {
          const [session] = await db.select().from(sessions).where(eq(sessions.id, link.sessionId));
          if (session && session.status !== "cancelled" && (await speakerIdsOf(db, session.id)).length === 1) {
            throw new HttpError(409, "That would leave a session with no speaker");
          }
        }
        await db.delete(speakers).where(eq(speakers.id, speaker.id));
        res.status(204).end();
      }).catch(next),
  );

  return r;
}
