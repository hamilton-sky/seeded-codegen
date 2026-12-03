import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { interviews } from "../db/schema.ts";
import { interviewCreateSchema, interviewUpdateSchema } from "../shared/interviews.ts";
import {
  badRequest,
  caller,
  conflict,
  handle,
  HttpError,
  notFound,
  param,
  parseBody,
  queryString,
  requireRole,
  serialized,
} from "./http.ts";
import { loadApplication, toInterview } from "./store.ts";

const lockedStages = ["offer", "hired"];

async function assertOpenForWriteUps(db: Db, applicationId: string, missing: (m: string) => HttpError) {
  const app = await loadApplication(db, applicationId);
  if (!app) throw missing("Unknown application: applicationId does not name an application");
  if (app.offerMade || lockedStages.includes(app.stage)) {
    throw conflict("Interview write-ups can't change once an offer has been made");
  }
  return app;
}

export function interviewsRouter(db: Db): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (req, res) => {
      const filters: SQL[] = [];
      const passed = queryString(req, "passed");
      if (passed !== undefined && passed !== "") {
        if (passed !== "true" && passed !== "false") throw badRequest("passed must be true or false");
        filters.push(eq(interviews.passed, passed === "true"));
      }
      const applicationId = queryString(req, "applicationId");
      if (applicationId) filters.push(eq(interviews.applicationId, applicationId));
      const rows = await db
        .select()
        .from(interviews)
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(asc(interviews.createdAt), asc(interviews.id));
      res.json(rows.map(toInterview));
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      const who = requireRole(req, ["interviewer", "manager"], "write up interviews");
      const input = parseBody(interviewCreateSchema, req.body);
      const id = randomUUID();
      await serialized(async () => {
        await assertOpenForWriteUps(db, input.applicationId, badRequest);
        await db.insert(interviews).values({
          id,
          applicationId: input.applicationId,
          score: input.score,
          passed: input.passed,
          notes: input.notes ?? null,
          interviewerId: who.userId!,
        });
      });
      const [row] = await db.select().from(interviews).where(eq(interviews.id, id));
      res.status(201).json(toInterview(row!));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const [row] = await db.select().from(interviews).where(eq(interviews.id, param(req, "id")));
      if (!row) throw notFound("Interview write-up not found");
      res.json(toInterview(row));
    }),
  );

  router.patch(
    "/:id",
    handle(async (req, res) => {
      const who = caller(req);
      if (!who.userId) throw new HttpError(401, "Say who you are with the x-user-id header");
      const id = param(req, "id");
      const result = await serialized(async () => {
        const [row] = await db.select().from(interviews).where(eq(interviews.id, id));
        if (!row) throw notFound("Interview write-up not found");
        if (row.interviewerId !== who.userId) throw new HttpError(403, "Only the interviewer who wrote it may change a write-up");
        const input = parseBody(interviewUpdateSchema, req.body);
        await assertOpenForWriteUps(db, row.applicationId, notFound);
        const set: Partial<typeof interviews.$inferInsert> = {};
        if (input.score !== undefined) set.score = input.score;
        if (input.passed !== undefined) set.passed = input.passed;
        if (input.notes !== undefined) set.notes = input.notes;
        if (Object.keys(set).length) await db.update(interviews).set(set).where(eq(interviews.id, id));
        const [after] = await db.select().from(interviews).where(eq(interviews.id, id));
        return toInterview(after!);
      });
      res.json(result);
    }),
  );

  router.delete(
    "/:id",
    handle(async (req, res) => {
      const who = caller(req);
      if (!who.userId) throw new HttpError(401, "Say who you are with the x-user-id header");
      const id = param(req, "id");
      await serialized(async () => {
        const [row] = await db.select().from(interviews).where(eq(interviews.id, id));
        if (!row) throw notFound("Interview write-up not found");
        if (row.interviewerId !== who.userId && who.role !== "manager") {
          throw new HttpError(403, "Only the interviewer who wrote it or a manager may remove a write-up");
        }
        await assertOpenForWriteUps(db, row.applicationId, notFound);
        await db.delete(interviews).where(eq(interviews.id, id));
      });
      res.status(204).end();
    }),
  );

  return router;
}
