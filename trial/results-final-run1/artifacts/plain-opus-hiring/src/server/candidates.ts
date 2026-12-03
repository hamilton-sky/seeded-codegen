import { Router } from "express";
import { and, asc, eq, ne, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { applications, candidates } from "../db/schema.ts";
import { candidateCreateSchema, candidateUpdateSchema } from "../shared/candidates.ts";
import { conflict, parseBody, queryText, requireRole, requireUser } from "./http.ts";
import { applicationViews, candidateView, candidateViews, getCandidate } from "./views.ts";

export function candidatesRouter(db: Db): Router {
  const router = Router();

  async function assertEmailFree(emailKey: string, exceptId?: string) {
    const where = exceptId
      ? and(eq(candidates.emailKey, emailKey), ne(candidates.id, exceptId))
      : eq(candidates.emailKey, emailKey);
    const [taken] = await db.select({ id: candidates.id }).from(candidates).where(where).limit(1);
    if (taken) throw conflict("A candidate with this email already exists");
  }

  router.get("/", async (req, res) => {
    const where: SQL[] = [];
    const source = queryText(req, "source");
    if (source !== undefined) where.push(eq(candidates.source, source));
    const rows = await db
      .select()
      .from(candidates)
      .where(and(...where))
      .orderBy(asc(candidates.createdAt), asc(candidates.id));
    res.json(await candidateViews(db, rows));
  });

  router.post("/", async (req, res) => {
    requireUser(req);
    const body = parseBody(candidateCreateSchema, req.body);
    const emailKey = body.email.toLowerCase();
    await assertEmailFree(emailKey);
    const [row] = await db
      .insert(candidates)
      .values({
        id: randomUUID(),
        fullName: body.fullName,
        email: body.email,
        emailKey,
        source: body.source,
        phone: body.phone ?? null,
        createdAt: new Date().toISOString(),
      })
      .returning();
    res.status(201).json(await candidateView(db, row!));
  });

  router.get("/:id", async (req, res) => {
    res.json(await candidateView(db, await getCandidate(db, req.params.id)));
  });

  router.get("/:id/applications", async (req, res) => {
    const candidate = await getCandidate(db, req.params.id);
    const rows = await db
      .select()
      .from(applications)
      .where(eq(applications.candidateId, candidate.id))
      .orderBy(asc(applications.createdAt), asc(applications.id));
    res.json(await applicationViews(db, rows));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["recruiter", "manager"], "change a candidate");
    const existing = await getCandidate(db, req.params.id);
    const body = parseBody(candidateUpdateSchema, req.body);
    const changes: Partial<typeof candidates.$inferInsert> = {};
    if (body.fullName !== undefined) changes.fullName = body.fullName;
    if (body.source !== undefined) changes.source = body.source;
    if (body.phone !== undefined) changes.phone = body.phone;
    if (body.email !== undefined) {
      changes.email = body.email;
      changes.emailKey = body.email.toLowerCase();
      await assertEmailFree(changes.emailKey, existing.id);
    }
    if (Object.keys(changes).length > 0) {
      await db.update(candidates).set(changes).where(eq(candidates.id, existing.id));
    }
    res.json(await candidateView(db, await getCandidate(db, existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"], "delete a candidate");
    const existing = await getCandidate(db, req.params.id);
    // Applications and their write-ups go with the candidate (ON DELETE CASCADE).
    await db.delete(candidates).where(eq(candidates.id, existing.id));
    res.status(204).end();
  });

  return router;
}
