import { randomUUID } from "node:crypto";
import express from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { sessions, speakers } from "../db/schema.ts";
import { speakerCreate, speakerPatch } from "../shared/speakers.ts";
import { conflict, firstIssue, notFound, paging, parseBody, badRequest } from "./http.ts";
import { sessionCounts, toSession, toSpeaker } from "./serialize.ts";

async function findSpeaker(tx: Tx, id: string) {
  const [row] = await tx.select().from(speakers).where(eq(speakers.id, id));
  if (!row) throw notFound("Speaker not found");
  return row;
}

async function assertEmailFree(tx: Tx, email: string, exceptId: string | null) {
  const rows = await tx
    .select({ id: speakers.id })
    .from(speakers)
    .where(sql`lower(${speakers.email}) = lower(${email})`);
  if (rows.some((r) => r.id !== exceptId)) throw conflict("That email is already used by another speaker");
}

const emptyToNull = (v: string | null | undefined) => (v ? v : null);

export function speakersRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const { limit, offset } = paging(req.query as Record<string, unknown>);
    const result = await db.transaction(async (tx) => {
      const rows = await tx.select().from(speakers).orderBy(asc(speakers.fullName), asc(speakers.id));
      const counts = await sessionCounts(tx);
      return rows.map((r) => toSpeaker(r, counts.get(r.id) ?? 0));
    });
    res.json({ items: result.slice(offset, offset + limit), total: result.length });
  });

  router.post("/", async (req, res) => {
    const input = parseBody(speakerCreate, req.body);
    const created = await db.transaction(async (tx) => {
      await assertEmailFree(tx, input.email, null);
      const [row] = await tx
        .insert(speakers)
        .values({
          id: randomUUID(),
          fullName: input.fullName,
          email: input.email,
          bio: emptyToNull(input.bio),
          website: emptyToNull(input.website),
        })
        .returning();
      return toSpeaker(row, 0);
    });
    res.status(201).json(created);
  });

  router.get("/:id", async (req, res) => {
    const id = req.params.id;
    const result = await db.transaction(async (tx) => {
      const row = await findSpeaker(tx, id);
      const counts = await sessionCounts(tx);
      return toSpeaker(row, counts.get(id) ?? 0);
    });
    res.json(result);
  });

  router.patch("/:id", async (req, res) => {
    const id = req.params.id;
    const patch = parseBody(speakerPatch, req.body);
    const result = await db.transaction(async (tx) => {
      const current = await findSpeaker(tx, id);
      const merged = speakerCreate.safeParse({
        fullName: current.fullName,
        email: current.email,
        bio: current.bio,
        website: current.website,
        ...patch,
      });
      if (!merged.success) throw badRequest(firstIssue(merged.error));
      await assertEmailFree(tx, merged.data.email, id);
      const [row] = await tx
        .update(speakers)
        .set({
          fullName: merged.data.fullName,
          email: merged.data.email,
          bio: emptyToNull(merged.data.bio),
          website: emptyToNull(merged.data.website),
        })
        .where(eq(speakers.id, id))
        .returning();
      const counts = await sessionCounts(tx);
      return toSpeaker(row, counts.get(id) ?? 0);
    });
    res.json(result);
  });

  router.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await db.transaction(async (tx) => {
      await findSpeaker(tx, id);
      const affected = await tx
        .select()
        .from(sessions)
        .where(sql`${sessions.speakerIds} @> ARRAY[${id}]::text[]`);
      for (const s of affected) {
        if (s.status !== "cancelled" && s.speakerIds.length <= 1) {
          throw conflict(`Cannot remove this speaker: "${s.title}" would be left with no speaker`);
        }
      }
      for (const s of affected) {
        await tx
          .update(sessions)
          .set({ speakerIds: s.speakerIds.filter((x) => x !== id) })
          .where(eq(sessions.id, s.id));
      }
      await tx.delete(speakers).where(eq(speakers.id, id));
    });
    res.status(204).end();
  });

  router.get("/:id/sessions", async (req, res) => {
    const id = req.params.id;
    const items = await db.transaction(async (tx) => {
      await findSpeaker(tx, id);
      const rows = await tx
        .select()
        .from(sessions)
        .where(and(sql`${sessions.speakerIds} @> ARRAY[${id}]::text[]`))
        .orderBy(asc(sessions.startsAt), asc(sessions.id));
      return rows.map(toSession);
    });
    res.json({ items, total: items.length });
  });

  return router;
}
