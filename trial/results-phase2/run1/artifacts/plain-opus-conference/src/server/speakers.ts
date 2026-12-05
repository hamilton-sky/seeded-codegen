import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { sessionSpeakers, sessions, speakers, type SpeakerRow } from "../db/schema.ts";
import { speakerCreateSchema, speakerUpdateSchema, type Speaker } from "../shared/speakers.ts";
import { conflict, notFound, parseBody } from "./http.ts";
import type { Ctx } from "./context.ts";
import { loadSessions } from "./sessions.ts";

export async function sessionCounts(ctx: Ctx, ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (ids.length === 0) return counts;
  const rows = await ctx.db
    .select({ speakerId: sessionSpeakers.speakerId, n: sql<number>`count(*)::int` })
    .from(sessionSpeakers)
    .innerJoin(sessions, eq(sessions.id, sessionSpeakers.sessionId))
    .where(and(inArray(sessionSpeakers.speakerId, ids), ne(sessions.status, "cancelled")))
    .groupBy(sessionSpeakers.speakerId);
  for (const r of rows) counts.set(r.speakerId, Number(r.n));
  return counts;
}

function toJson(row: SpeakerRow, count: number): Speaker {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    bio: row.bio ?? null,
    website: row.website ?? null,
    sessionCount: count,
  };
}

export async function getSpeaker(ctx: Ctx, id: string): Promise<Speaker> {
  const [row] = await ctx.db.select().from(speakers).where(eq(speakers.id, id));
  if (!row) throw notFound(`Speaker ${id} not found`);
  const counts = await sessionCounts(ctx, [id]);
  return toJson(row, counts.get(id) ?? 0);
}

async function assertEmailFree(ctx: Ctx, email: string, exceptId?: string) {
  const cond = sql`lower(${speakers.email}) = lower(${email})`;
  const [hit] = await ctx.db
    .select({ id: speakers.id })
    .from(speakers)
    .where(exceptId ? and(cond, ne(speakers.id, exceptId)) : cond);
  if (hit) throw conflict(`A speaker with the email ${email} already exists`);
}

export function speakersRouter(ctx: Ctx) {
  const r = Router();

  r.get("/", async (_req, res) => {
    const rows = await ctx.db.select().from(speakers).orderBy(asc(speakers.fullName), asc(speakers.id));
    const counts = await sessionCounts(ctx, rows.map((s) => s.id));
    res.json(rows.map((s) => toJson(s, counts.get(s.id) ?? 0)));
  });

  r.post("/", async (req, res) => {
    const input = parseBody(speakerCreateSchema, req.body);
    const out = await ctx.lock.run(async () => {
      await assertEmailFree(ctx, input.email);
      const id = randomUUID();
      await ctx.db.insert(speakers).values({
        id,
        fullName: input.fullName,
        email: input.email,
        bio: input.bio ?? null,
        website: input.website ?? null,
      });
      return getSpeaker(ctx, id);
    });
    res.status(201).json(out);
  });

  r.get("/:id", async (req, res) => {
    res.json(await getSpeaker(ctx, req.params.id));
  });

  r.get("/:id/sessions", async (req, res) => {
    await getSpeaker(ctx, req.params.id);
    const links = await ctx.db
      .select({ id: sessionSpeakers.sessionId })
      .from(sessionSpeakers)
      .where(eq(sessionSpeakers.speakerId, req.params.id));
    res.json(await loadSessions(ctx, links.map((l) => l.id)));
  });

  r.patch("/:id", async (req, res) => {
    const id = req.params.id;
    await getSpeaker(ctx, id);
    const input = parseBody(speakerUpdateSchema, req.body);
    const out = await ctx.lock.run(async () => {
      await getSpeaker(ctx, id);
      if (input.email !== undefined) await assertEmailFree(ctx, input.email, id);
      const patch: Partial<SpeakerRow> = {};
      if (input.fullName !== undefined) patch.fullName = input.fullName;
      if (input.email !== undefined) patch.email = input.email;
      if (input.bio !== undefined) patch.bio = input.bio;
      if (input.website !== undefined) patch.website = input.website;
      if (Object.keys(patch).length) await ctx.db.update(speakers).set(patch).where(eq(speakers.id, id));
      return getSpeaker(ctx, id);
    });
    res.json(out);
  });

  r.delete("/:id", async (req, res) => {
    const id = req.params.id;
    await ctx.lock.run(async () => {
      await getSpeaker(ctx, id);
      // Sessions (not cancelled) where this speaker is the only one left.
      const sole = await ctx.db.execute<{ title: string }>(sql`
        select s.title from sessions s
        join session_speakers ss on ss.session_id = s.id
        where ss.speaker_id = ${id} and s.status <> 'cancelled'
          and (select count(*) from session_speakers o where o.session_id = s.id) = 1
        order by s.starts_at`);
      if (sole.rows.length) {
        const titles = sole.rows.map((r) => `"${r.title}"`).join(", ");
        throw conflict(`This speaker is the only speaker of ${titles}; add another speaker or cancel first`);
      }
      await ctx.db.delete(speakers).where(eq(speakers.id, id));
    });
    res.status(204).end();
  });

  return r;
}
