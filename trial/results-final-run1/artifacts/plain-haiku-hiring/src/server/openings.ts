import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, count, eq, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { applications, openings } from "../db/schema.ts";
import { openingCreate, openingUpdate } from "../shared/openings.ts";
import { departments, openingStatuses, type OpeningStatus } from "../shared/enums.ts";
import type { AppContext } from "./context.ts";
import {
  conflict,
  notFound,
  parseBody,
  parseQuery,
  queryFilters,
  requireRole,
} from "./http.ts";
import { applicationView, hiredCount, openingView, type OpeningRow } from "./views.ts";
import { closeExpiredOpenings, todayIso } from "./sweep.ts";

const openingFilters = z.object({
  department: z.enum(departments).optional(),
  status: z.enum(openingStatuses).optional(),
  location: z.string().optional(),
});

export async function loadOpening(db: Db, id: string): Promise<OpeningRow> {
  const [row] = await db.select().from(openings).where(eq(openings.id, id));
  if (!row) throw notFound("Opening");
  return row;
}

export function openingsRouter(ctx: AppContext): Router {
  const router = Router();
  const { db } = ctx;

  async function transition(
    id: string,
    from: readonly OpeningStatus[],
    to: OpeningStatus,
    refusal: string,
    guard?: (row: OpeningRow) => Promise<void>,
  ) {
    const row = await loadOpening(db, id);
    if (!(from as readonly string[]).includes(row.status)) throw conflict(refusal);
    if (guard) await guard(row);
    const [updated] = await db
      .update(openings)
      .set({ status: to })
      .where(eq(openings.id, id))
      .returning();
    return openingView(db, updated);
  }

  router.get("/", async (req, res) => {
    await closeExpiredOpenings(db);
    const filters = parseQuery(
      openingFilters,
      queryFilters(req.query as Record<string, unknown>),
    );
    const conditions: SQL[] = [];
    if (filters.department) conditions.push(eq(openings.department, filters.department));
    if (filters.status) conditions.push(eq(openings.status, filters.status));
    if (filters.location) conditions.push(eq(openings.location, filters.location));
    const rows = await db
      .select()
      .from(openings)
      .where(and(...conditions))
      .orderBy(asc(openings.createdAt), asc(openings.id));
    res.json(await Promise.all(rows.map((row) => openingView(db, row))));
  });

  router.post("/", async (req, res) => {
    requireRole(req, ["manager"]);
    const body = parseBody(openingCreate, req.body);
    const [row] = await db
      .insert(openings)
      .values({
        id: randomUUID(),
        ...body,
        status: "open",
        createdAt: new Date().toISOString(),
      })
      .returning();
    res.status(201).json(await openingView(db, row));
  });

  router.get("/:id", async (req, res) => {
    await closeExpiredOpenings(db);
    const row = await loadOpening(db, req.params.id);
    res.json(await openingView(db, row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    const current = await loadOpening(db, req.params.id);
    const body = parseBody(openingUpdate, req.body);
    if (body.headcount !== undefined && body.headcount < (await hiredCount(db, current.id))) {
      throw conflict("Headcount cannot be less than the number already hired");
    }
    if (Object.keys(body).length === 0) {
      res.json(await openingView(db, current));
      return;
    }
    const [row] = await db
      .update(openings)
      .set(body)
      .where(eq(openings.id, current.id))
      .returning();
    res.json(await openingView(db, row));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const row = await loadOpening(db, req.params.id);
    const [result] = await db
      .select({ n: count() })
      .from(applications)
      .where(eq(applications.openingId, row.id));
    if (result.n > 0) throw conflict("This role still has applications and cannot be deleted");
    await db.delete(openings).where(eq(openings.id, row.id));
    res.status(204).end();
  });

  router.get("/:id/applications", async (req, res) => {
    const row = await loadOpening(db, req.params.id);
    const rows = await db
      .select()
      .from(applications)
      .where(eq(applications.openingId, row.id))
      .orderBy(asc(applications.createdAt), asc(applications.id));
    res.json(await Promise.all(rows.map((application) => applicationView(db, application))));
  });

  router.post("/:id/hold", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    res.json(
      await transition(req.params.id, ["open"], "on-hold", "Only an open role can be put on hold"),
    );
  });

  router.post("/:id/resume", async (req, res) => {
    requireRole(req, ["recruiter", "manager"]);
    res.json(
      await transition(req.params.id, ["on-hold"], "open", "Only a role on hold can be resumed"),
    );
  });

  router.post("/:id/fill", async (req, res) => {
    requireRole(req, ["manager"]);
    res.json(
      await transition(
        req.params.id,
        ["open", "on-hold"],
        "filled",
        "Only an open or on-hold role can be marked filled",
        async (row) => {
          if ((await hiredCount(db, row.id)) < 1) {
            throw conflict("A role can be marked filled only once someone has been hired for it");
          }
        },
      ),
    );
  });

  router.post("/:id/close", async (req, res) => {
    requireRole(req, ["manager"]);
    res.json(
      await transition(
        req.params.id,
        ["open", "on-hold"],
        "closed",
        "Only an open or on-hold role can be closed",
      ),
    );
  });

  router.post("/:id/reopen", async (req, res) => {
    requireRole(req, ["manager"]);
    res.json(
      await transition(req.params.id, ["closed"], "open", "Only a closed role can be reopened", async (row) => {
        if (row.closesOn !== null && row.closesOn < todayIso()) {
          throw conflict("The closing date has passed, so the role cannot be reopened");
        }
      }),
    );
  });

  return router;
}
