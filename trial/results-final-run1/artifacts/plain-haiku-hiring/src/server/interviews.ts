import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { applications, interviews } from "../db/schema.ts";
import { interviewCreate, interviewUpdate } from "../shared/interviews.ts";
import type { AppContext } from "./context.ts";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  parseBody,
  parseQuery,
  queryFilters,
  requireRole,
  requireUser,
} from "./http.ts";
import { interviewView, type InterviewRow } from "./views.ts";

const interviewFilters = z.object({ passed: z.enum(["true", "false"]).optional() });

async function loadInterview(db: Db, id: string): Promise<InterviewRow> {
  const [row] = await db.select().from(interviews).where(eq(interviews.id, id));
  if (!row) throw notFound("Interview");
  return row;
}

// Write-ups are locked once an offer has been made.
async function assertUnlocked(db: Db, applicationId: string): Promise<void> {
  const [app] = await db.select().from(applications).where(eq(applications.id, applicationId));
  if (!app) return;
  if (app.offeredAt !== null || app.stage === "offer" || app.stage === "hired") {
    throw conflict("Interview write-ups are locked once an offer has been made");
  }
}

export function interviewsRouter(ctx: AppContext): Router {
  const router = Router();
  const { db } = ctx;

  router.get("/", async (req, res) => {
    const filters = parseQuery(interviewFilters, queryFilters(req.query as Record<string, unknown>));
    const conditions: SQL[] = [];
    if (filters.passed !== undefined) conditions.push(eq(interviews.passed, filters.passed === "true"));
    const rows = await db
      .select()
      .from(interviews)
      .where(and(...conditions))
      .orderBy(asc(interviews.createdAt), asc(interviews.id));
    res.json(rows.map((row) => interviewView(row)));
  });

  router.post("/", async (req, res) => {
    const who = requireRole(req, ["interviewer", "manager"]);
    const body = parseBody(interviewCreate, req.body);
    const [app] = await db.select().from(applications).where(eq(applications.id, body.applicationId));
    if (!app) throw badRequest("Unknown application");
    if (app.stage !== "interview") {
      throw conflict("Interviews can be written up only while the application is at interview");
    }
    const [row] = await db
      .insert(interviews)
      .values({
        id: randomUUID(),
        applicationId: app.id,
        score: body.score,
        passed: body.passed,
        notes: body.notes,
        interviewerId: who.id,
        createdAt: new Date().toISOString(),
      })
      .returning();
    res.status(201).json(interviewView(row));
  });

  router.get("/:id", async (req, res) => {
    const row = await loadInterview(db, req.params.id);
    res.json(interviewView(row));
  });

  // Only the interviewer who wrote a write-up may change it.
  router.patch("/:id", async (req, res) => {
    const who = requireUser(req);
    const current = await loadInterview(db, req.params.id);
    if (current.interviewerId !== who.id) {
      throw forbidden("Only the interviewer who wrote this write-up can change it");
    }
    await assertUnlocked(db, current.applicationId);
    const body = parseBody(interviewUpdate, req.body);
    if (Object.keys(body).length === 0) {
      res.json(interviewView(current));
      return;
    }
    const [row] = await db
      .update(interviews)
      .set(body)
      .where(eq(interviews.id, current.id))
      .returning();
    res.json(interviewView(row));
  });

  // The author or a manager may remove a write-up.
  router.delete("/:id", async (req, res) => {
    const who = requireUser(req);
    const current = await loadInterview(db, req.params.id);
    if (current.interviewerId !== who.id && who.role !== "manager") {
      throw forbidden("Only the interviewer who wrote this write-up or a manager can remove it");
    }
    await assertUnlocked(db, current.applicationId);
    await db.delete(interviews).where(eq(interviews.id, current.id));
    res.status(204).end();
  });

  return router;
}
