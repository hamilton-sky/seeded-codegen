import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq, inArray, type SQL, and } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { applications, candidates, interviews } from "../db/schema.ts";
import { candidateCreate, candidateUpdate } from "../shared/candidates.ts";
import { sources } from "../shared/enums.ts";
import type { AppContext } from "./context.ts";
import {
  conflict,
  notFound,
  parseBody,
  parseQuery,
  queryFilters,
  requireRole,
} from "./http.ts";
import { applicationView, candidateView, type CandidateRow } from "./views.ts";

const candidateFilters = z.object({ source: z.enum(sources).optional() });

export async function loadCandidate(db: Db, id: string): Promise<CandidateRow> {
  const [row] = await db.select().from(candidates).where(eq(candidates.id, id));
  if (!row) throw notFound("Candidate");
  return row;
}

async function assertEmailFree(db: Db, email: string, exceptId?: string): Promise<void> {
  const [taken] = await db
    .select({ id: candidates.id })
    .from(candidates)
    .where(eq(candidates.email, email));
  if (taken && taken.id !== exceptId) {
    throw conflict("That email address already belongs to a candidate");
  }
}

export function candidatesRouter(ctx: AppContext): Router {
  const router = Router();
  const { db } = ctx;

  router.get("/", async (req, res) => {
    const filters = parseQuery(candidateFilters, queryFilters(req.query as Record<string, unknown>));
    const conditions: SQL[] = [];
    if (filters.source) conditions.push(eq(candidates.source, filters.source));
    const rows = await db
      .select()
      .from(candidates)
      .where(and(...conditions))
      .orderBy(asc(candidates.createdAt), asc(candidates.id));
    res.json(await Promise.all(rows.map((row) => candidateView(db, row))));
  });

  // Anyone may add themselves as a candidate.
  router.post("/", async (req, res) => {
    const body = parseBody(candidateCreate, req.body);
    await assertEmailFree(db, body.email);
    const [row] = await db
      .insert(candidates)
      .values({ id: randomUUID(), ...body, createdAt: new Date().toISOString() })
      .returning();
    res.status(201).json(await candidateView(db, row));
  });

  router.get("/:id", async (req, res) => {
    const row = await loadCandidate(db, req.params.id);
    res.json(await candidateView(db, row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    const current = await loadCandidate(db, req.params.id);
    const body = parseBody(candidateUpdate, req.body);
    if (body.email !== undefined) await assertEmailFree(db, body.email, current.id);
    if (Object.keys(body).length === 0) {
      res.json(await candidateView(db, current));
      return;
    }
    const [row] = await db
      .update(candidates)
      .set(body)
      .where(eq(candidates.id, current.id))
      .returning();
    res.json(await candidateView(db, row));
  });

  // Removing a candidate also removes their applications and the interview write-ups on them.
  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const row = await loadCandidate(db, req.params.id);
    const apps = await db
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.candidateId, row.id));
    if (apps.length > 0) {
      const appIds = apps.map((app) => app.id);
      await db.delete(interviews).where(inArray(interviews.applicationId, appIds));
      await db.delete(applications).where(inArray(applications.id, appIds));
    }
    await db.delete(candidates).where(eq(candidates.id, row.id));
    res.status(204).end();
  });

  router.get("/:id/applications", async (req, res) => {
    const row = await loadCandidate(db, req.params.id);
    const rows = await db
      .select()
      .from(applications)
      .where(eq(applications.candidateId, row.id))
      .orderBy(asc(applications.createdAt), asc(applications.id));
    res.json(await Promise.all(rows.map((application) => applicationView(db, application))));
  });

  return router;
}
