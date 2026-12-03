import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, count, eq, notInArray, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { applications, candidates, interviews, openings } from "../db/schema.ts";
import { applicationCreate, applicationUpdate } from "../shared/applications.ts";
import { stages, type Stage } from "../shared/enums.ts";
import type { AppContext } from "./context.ts";
import {
  badRequest,
  conflict,
  notFound,
  parseBody,
  parseQuery,
  queryFilters,
  requireRole,
} from "./http.ts";
import { loadOpening } from "./openings.ts";
import { applicationView, hiredCount, interviewView, type ApplicationRow } from "./views.ts";
import { closeExpiredOpenings } from "./sweep.ts";

const applicationFilters = z.object({
  stage: z.enum(stages).optional(),
  openingId: z.string().optional(),
  candidateId: z.string().optional(),
  limit: z.coerce.number().int().min(1).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

// Stages where the application is still undecided: it can be rejected or withdrawn.
const UNDECIDED: readonly Stage[] = ["applied", "screening", "interview", "offer"];

export async function loadApplication(db: Db, id: string): Promise<ApplicationRow> {
  const [row] = await db.select().from(applications).where(eq(applications.id, id));
  if (!row) throw notFound("Application");
  return row;
}

export function applicationsRouter(ctx: AppContext): Router {
  const router = Router();
  const { db } = ctx;

  async function moveTo(
    id: string,
    from: readonly Stage[],
    to: Stage,
    refusal: string,
    extra: { offeredAt?: string } = {},
  ): Promise<ApplicationRow> {
    const app = await loadApplication(db, id);
    if (!(from as readonly string[]).includes(app.stage)) throw conflict(refusal);
    const [updated] = await db
      .update(applications)
      .set({ stage: to, ...extra })
      .where(eq(applications.id, id))
      .returning();
    return updated;
  }

  router.get("/", async (req, res) => {
    const filters = parseQuery(applicationFilters, queryFilters(req.query as Record<string, unknown>));
    const conditions: SQL[] = [];
    if (filters.stage) conditions.push(eq(applications.stage, filters.stage));
    if (filters.openingId) conditions.push(eq(applications.openingId, filters.openingId));
    if (filters.candidateId) conditions.push(eq(applications.candidateId, filters.candidateId));
    const where = and(...conditions);
    const [totalRow] = await db.select({ n: count() }).from(applications).where(where);
    const rows = await db
      .select()
      .from(applications)
      .where(where)
      .orderBy(asc(applications.createdAt), asc(applications.id))
      .limit(filters.limit ?? 20)
      .offset(filters.offset ?? 0);
    res.json({
      items: await Promise.all(rows.map((row) => applicationView(db, row))),
      total: totalRow.n,
    });
  });

  // Anyone may apply, while the role is open and the candidate has no active application for it.
  router.post("/", async (req, res) => {
    const body = parseBody(applicationCreate, req.body);
    await closeExpiredOpenings(db);
    const [opening] = await db.select().from(openings).where(eq(openings.id, body.openingId));
    if (!opening) throw badRequest("Unknown opening");
    const [candidate] = await db.select().from(candidates).where(eq(candidates.id, body.candidateId));
    if (!candidate) throw badRequest("Unknown candidate");
    if (opening.status !== "open") throw conflict("This role is not open for applications");
    const [active] = await db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.openingId, opening.id),
          eq(applications.candidateId, candidate.id),
          notInArray(applications.stage, ["rejected", "withdrawn"]),
        ),
      );
    if (active) throw conflict("This candidate has already applied to this role");
    const now = new Date().toISOString();
    const [row] = await db
      .insert(applications)
      .values({
        id: randomUUID(),
        openingId: opening.id,
        candidateId: candidate.id,
        coverNote: body.coverNote,
        stage: "applied",
        offeredAt: null,
        createdAt: now,
      })
      .returning();
    ctx.notify({
      event: "application.created",
      applicationId: row.id,
      openingId: row.openingId,
      candidateId: row.candidateId,
      at: now,
    });
    res.status(201).json(await applicationView(db, row));
  });

  router.get("/:id", async (req, res) => {
    const row = await loadApplication(db, req.params.id);
    res.json(await applicationView(db, row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    const current = await loadApplication(db, req.params.id);
    const body = parseBody(applicationUpdate, req.body);
    if (Object.keys(body).length === 0) {
      res.json(await applicationView(db, current));
      return;
    }
    const [row] = await db
      .update(applications)
      .set(body)
      .where(eq(applications.id, current.id))
      .returning();
    res.json(await applicationView(db, row));
  });

  // Removing an application also removes its interview write-ups.
  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const row = await loadApplication(db, req.params.id);
    await db.delete(interviews).where(eq(interviews.applicationId, row.id));
    await db.delete(applications).where(eq(applications.id, row.id));
    res.status(204).end();
  });

  router.get("/:id/interviews", async (req, res) => {
    const row = await loadApplication(db, req.params.id);
    const rows = await db
      .select()
      .from(interviews)
      .where(eq(interviews.applicationId, row.id))
      .orderBy(asc(interviews.createdAt), asc(interviews.id));
    res.json(rows.map((interview) => interviewView(interview)));
  });

  router.post("/:id/screen", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    const row = await moveTo(req.params.id, ["applied"], "screening", "Only an applied application can be screened");
    res.json(await applicationView(db, row));
  });

  router.post("/:id/invite", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    const row = await moveTo(req.params.id, ["screening"], "interview", "Only a screened application can be invited to interview");
    res.json(await applicationView(db, row));
  });

  router.post("/:id/offer", async (req, res) => {
    requireRole(req, ["manager"]);
    const app = await loadApplication(db, req.params.id);
    if (app.stage !== "interview") throw conflict("Only an application at interview can receive an offer");
    const view = await applicationView(db, app);
    if (view.passCount < 2) {
      throw conflict("At least two interviews must have passed the candidate before an offer");
    }
    const row = await moveTo(app.id, ["interview"], "offer", "Only an application at interview can receive an offer", {
      offeredAt: new Date().toISOString(),
    });
    res.json(await applicationView(db, row));
  });

  router.post("/:id/hire", async (req, res) => {
    requireRole(req, ["manager"]);
    const app = await loadApplication(db, req.params.id);
    if (app.stage !== "offer") throw conflict("Only an application with an offer can be hired");
    const opening = await loadOpening(db, app.openingId);
    if (opening.status !== "open") throw conflict("You can only hire into a role that is still open");
    const [updated] = await db
      .update(applications)
      .set({ stage: "hired" })
      .where(eq(applications.id, app.id))
      .returning();
    // Hiring the last person the role asked for fills it.
    if ((await hiredCount(db, opening.id)) >= opening.headcount) {
      await db.update(openings).set({ status: "filled" }).where(eq(openings.id, opening.id));
    }
    ctx.notify({
      event: "application.hired",
      applicationId: updated.id,
      openingId: updated.openingId,
      candidateId: updated.candidateId,
      at: new Date().toISOString(),
    });
    res.json(await applicationView(db, updated));
  });

  router.post("/:id/reject", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    const row = await moveTo(req.params.id, UNDECIDED, "rejected", "Only an undecided application can be rejected");
    res.json(await applicationView(db, row));
  });

  // Candidates withdraw their own applications, so no staff role is needed.
  router.post("/:id/withdraw", async (req, res) => {
    const row = await moveTo(req.params.id, UNDECIDED, "withdrawn", "Only an undecided application can be withdrawn");
    res.json(await applicationView(db, row));
  });

  return router;
}
