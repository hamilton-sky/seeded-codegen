import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { sessions, speakers } from "../db/schema.ts";
import { speakerCreateSchema, speakerUpdateSchema } from "../shared/speakers.ts";
import { conflict, notFound, parseBody } from "./errors.ts";
import {
  blank,
  loadSessions,
  paginate,
  parsePaging,
  toSession,
  toSpeaker,
  type SpeakerRow,
} from "./data.ts";
import { exclusive } from "./lock.ts";

function emailTaken(rows: SpeakerRow[], email: string, selfId: string | null): boolean {
  return rows.some((r) => r.id !== selfId && r.email.toLowerCase() === email.toLowerCase());
}

export function speakersRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const paging = parsePaging(req.query, null);
    const [rows, all] = await Promise.all([
      db.select().from(speakers).orderBy(speakers.fullName),
      loadSessions(db),
    ]);
    res.json(paginate(rows.map((row) => toSpeaker(row, all)), paging));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(speakerCreateSchema, req.body);
    const created = await exclusive(async () => {
      const existing = await db.select().from(speakers);
      if (emailTaken(existing, input.email, null)) {
        throw conflict("that email is already used by another speaker");
      }
      const [row] = await db
        .insert(speakers)
        .values({
          id: randomUUID(),
          fullName: input.fullName,
          email: input.email,
          bio: blank(input.bio),
          website: blank(input.website),
        })
        .returning();
      return row;
    });
    res.status(201).json(toSpeaker(created, await loadSessions(db)));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(speakers).where(eq(speakers.id, req.params.id));
    if (!row) throw notFound("speaker not found");
    res.json(toSpeaker(row, await loadSessions(db)));
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const input = parseBody(speakerUpdateSchema, req.body);
    const updated = await exclusive(async () => {
      const [current] = await db.select().from(speakers).where(eq(speakers.id, id));
      if (!current) throw notFound("speaker not found");
      if (input.email !== undefined && emailTaken(await db.select().from(speakers), input.email, id)) {
        throw conflict("that email is already used by another speaker");
      }
      const [row] = await db
        .update(speakers)
        .set({
          fullName: input.fullName ?? current.fullName,
          email: input.email ?? current.email,
          bio: input.bio === undefined ? current.bio : blank(input.bio),
          website: input.website === undefined ? current.website : blank(input.website),
        })
        .where(eq(speakers.id, id))
        .returning();
      return row;
    });
    res.json(toSpeaker(updated, await loadSessions(db)));
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await exclusive(async () => {
      const [current] = await db.select().from(speakers).where(eq(speakers.id, id));
      if (!current) throw notFound("speaker not found");
      const all = await loadSessions(db);
      const stranded = all.find(
        (s) => s.status !== "cancelled" && s.speakerIds.length === 1 && s.speakerIds[0] === id,
      );
      if (stranded) {
        throw conflict(`"${stranded.title}" would be left with no speaker`);
      }
      for (const s of all) {
        if (!s.speakerIds.includes(id)) continue;
        await db
          .update(sessions)
          .set({ speakerIds: s.speakerIds.filter((x) => x !== id) })
          .where(eq(sessions.id, s.id));
      }
      await db.delete(speakers).where(eq(speakers.id, id));
    });
    res.status(204).end();
  });

  router.get("/:id/sessions", async (req, res) => {
    const id = req.params.id;
    const [current] = await db.select().from(speakers).where(eq(speakers.id, id));
    if (!current) throw notFound("speaker not found");
    const list = (await loadSessions(db))
      .filter((s) => s.speakerIds.includes(id))
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id));
    res.json(paginate(list.map(toSession), parsePaging(req.query, null)));
  });

  return router;
}
