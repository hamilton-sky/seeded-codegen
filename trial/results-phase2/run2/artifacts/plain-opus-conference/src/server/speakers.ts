import { Router } from "express";
import { asc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { sessionSpeakers, sessions, speakers } from "../db/schema.ts";
import { speakerCreateSchema, speakerPatchSchema, type Speaker } from "../shared/speakers.ts";
import { conflict, exclusive, notFound, parseBody } from "./http.ts";
import { notCancelledCount, serialize, setSpeakers, speakerIdsBySession, type Exec } from "./sessionStore.ts";

const columns = {
  id: speakers.id,
  fullName: speakers.fullName,
  email: speakers.email,
  bio: speakers.bio,
  website: speakers.website,
  sessionCount: notCancelledCount,
};

export function speakersRouter(db: Db): Router {
  const router = Router();

  async function load(tx: Exec, id: string): Promise<Speaker> {
    const [row] = await tx.select(columns).from(speakers).where(eq(speakers.id, id));
    if (!row) throw notFound(`Speaker ${id} not found`);
    return row;
  }

  async function assertEmailFree(tx: Exec, email: string, exceptId?: string) {
    const [taken] = await tx
      .select({ id: speakers.id })
      .from(speakers)
      .where(sql`lower(${speakers.email}) = lower(${email})`);
    if (taken && taken.id !== exceptId) throw conflict(`A speaker with the email ${email} already exists`);
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(speakers).orderBy(asc(speakers.fullName), asc(speakers.id)));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(speakerCreateSchema, req.body);
    const speaker = await exclusive(async () => {
      await assertEmailFree(db, input.email);
      const id = randomUUID();
      await db.insert(speakers).values({
        id,
        fullName: input.fullName,
        email: input.email,
        bio: input.bio ?? null,
        website: input.website ?? null,
      });
      return load(db, id);
    });
    res.status(201).json(speaker);
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(db, req.params.id));
  });

  router.get("/:id/sessions", async (req, res) => {
    await load(db, req.params.id);
    const rows = await db
      .select({ session: sessions })
      .from(sessionSpeakers)
      .innerJoin(sessions, eq(sessions.id, sessionSpeakers.sessionId))
      .where(eq(sessionSpeakers.speakerId, req.params.id))
      .orderBy(asc(sessions.startsAt), asc(sessions.title));
    res.json(
      await serialize(
        db,
        rows.map((r) => r.session),
      ),
    );
  });

  router.patch("/:id", async (req, res) => {
    const speaker = await exclusive(async () => {
      await load(db, req.params.id);
      const input = parseBody(speakerPatchSchema, req.body);
      if (input.email !== undefined) await assertEmailFree(db, input.email, req.params.id);
      const changes = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
      if (Object.keys(changes).length) await db.update(speakers).set(changes).where(eq(speakers.id, req.params.id));
      return load(db, req.params.id);
    });
    res.json(speaker);
  });

  router.delete("/:id", async (req, res) => {
    await exclusive(() =>
      db.transaction(async (tx) => {
        const speaker = await load(tx, req.params.id);
        const theirs = await tx
          .select({ session: sessions })
          .from(sessionSpeakers)
          .innerJoin(sessions, eq(sessions.id, sessionSpeakers.sessionId))
          .where(eq(sessionSpeakers.speakerId, speaker.id));
        const lineups = await speakerIdsBySession(
          tx,
          theirs.map((t) => t.session.id),
        );
        const stranded = theirs.find(
          (t) => t.session.status !== "cancelled" && (lineups.get(t.session.id) ?? []).length <= 1,
        );
        if (stranded) {
          throw conflict(
            `${speaker.fullName} is the only speaker of "${stranded.session.title}"; add another speaker or cancel it first`,
          );
        }
        for (const t of theirs) {
          await setSpeakers(
            tx,
            t.session.id,
            (lineups.get(t.session.id) ?? []).filter((id) => id !== speaker.id),
          );
        }
        await tx.delete(speakers).where(eq(speakers.id, speaker.id));
      }),
    );
    res.status(204).end();
  });

  return router;
}
