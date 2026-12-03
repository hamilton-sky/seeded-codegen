import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import type { ApplicationRow } from "../db/schema.ts";
import { interviews } from "../db/schema.ts";
import { interviewCreateSchema, interviewUpdateSchema } from "../shared/interviews.ts";
import {
  badRequest,
  conflict,
  HttpError,
  parseBody,
  queryText,
  requireRole,
  requireUser,
} from "./http.ts";
import { findApplication, getApplication, getInterview, interviewView } from "./views.ts";

/** Write-ups can be added, changed or removed only until an offer is made. */
function assertWriteUpsOpen(app: ApplicationRow) {
  if (app.stage === "offer" || app.stage === "hired") {
    throw conflict("Interview write-ups can't change once an offer has been made");
  }
}

export function interviewsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const where: SQL[] = [];
    const passed = queryText(req, "passed");
    if (passed !== undefined) {
      if (passed !== "true" && passed !== "false") throw badRequest("passed must be true or false");
      where.push(eq(interviews.passed, passed === "true"));
    }
    const applicationId = queryText(req, "applicationId");
    if (applicationId !== undefined) where.push(eq(interviews.applicationId, applicationId));
    const rows = await db
      .select()
      .from(interviews)
      .where(and(...where))
      .orderBy(asc(interviews.createdAt), asc(interviews.id));
    res.json(rows.map(interviewView));
  });

  router.post("/", async (req, res) => {
    const caller = requireRole(req, ["interviewer", "manager"], "write up an interview");
    const body = parseBody(interviewCreateSchema, req.body);
    const app = await findApplication(db, body.applicationId);
    if (!app) throw badRequest(`Unknown application ${body.applicationId}`);
    assertWriteUpsOpen(app);
    const [row] = await db
      .insert(interviews)
      .values({
        id: randomUUID(),
        applicationId: app.id,
        score: body.score,
        passed: body.passed,
        notes: body.notes ?? null,
        interviewerId: caller.userId,
        createdAt: new Date().toISOString(),
      })
      .returning();
    res.status(201).json(interviewView(row!));
  });

  router.get("/:id", async (req, res) => {
    res.json(interviewView(await getInterview(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const caller = requireUser(req);
    const existing = await getInterview(db, req.params.id);
    if (existing.interviewerId !== caller.userId) {
      throw new HttpError(403, "Only the person who wrote this write-up may change it");
    }
    const body = parseBody(interviewUpdateSchema, req.body);
    assertWriteUpsOpen(await getApplication(db, existing.applicationId));
    const changes = Object.fromEntries(
      Object.entries(body).filter(([, v]) => v !== undefined),
    ) as Partial<typeof body>;
    if (Object.keys(changes).length > 0) {
      await db.update(interviews).set(changes).where(eq(interviews.id, existing.id));
    }
    res.json(interviewView(await getInterview(db, existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    const caller = requireUser(req);
    const existing = await getInterview(db, req.params.id);
    if (existing.interviewerId !== caller.userId && caller.role !== "manager") {
      throw new HttpError(403, "Only the person who wrote this write-up or a manager may remove it");
    }
    assertWriteUpsOpen(await getApplication(db, existing.applicationId));
    await db.delete(interviews).where(eq(interviews.id, existing.id));
    res.status(204).end();
  });

  return router;
}
