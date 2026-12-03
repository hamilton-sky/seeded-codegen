import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { applications, openings } from "../db/schema.ts";
import {
  openingCreateSchema,
  openingUpdateSchema,
  type OpeningMove,
  type OpeningStatus,
} from "../shared/openings.ts";
import { conflict, parseBody, queryText, requireRole } from "./http.ts";
import { applicationViews, getOpening, openingView, openingViews, syncFilled } from "./views.ts";

type MoveRule = {
  from: OpeningStatus[];
  to: OpeningStatus;
  roles: ("recruiter" | "manager")[];
  what: string;
};

const moves: Record<OpeningMove, MoveRule> = {
  hold: { from: ["open"], to: "on-hold", roles: ["recruiter", "manager"], what: "put a role on hold" },
  resume: { from: ["on-hold"], to: "open", roles: ["recruiter", "manager"], what: "resume a role" },
  fill: { from: ["open", "on-hold"], to: "filled", roles: ["manager"], what: "mark a role filled" },
  close: { from: ["open", "on-hold", "filled"], to: "closed", roles: ["manager"], what: "close a role" },
  reopen: { from: ["closed"], to: "open", roles: ["manager"], what: "reopen a role" },
};

export function openingsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const where: SQL[] = [];
    const department = queryText(req, "department");
    const status = queryText(req, "status");
    const location = queryText(req, "location");
    if (department !== undefined) where.push(eq(openings.department, department));
    if (status !== undefined) where.push(eq(openings.status, status));
    if (location !== undefined) where.push(eq(openings.location, location));
    const rows = await db
      .select()
      .from(openings)
      .where(and(...where))
      .orderBy(asc(openings.createdAt), asc(openings.id));
    res.json(await openingViews(db, rows));
  });

  router.post("/", async (req, res) => {
    requireRole(req, ["manager"], "open a role");
    const body = parseBody(openingCreateSchema, req.body);
    const [row] = await db
      .insert(openings)
      .values({
        id: randomUUID(),
        title: body.title,
        department: body.department,
        location: body.location,
        headcount: body.headcount,
        closesOn: body.closesOn ?? null,
        status: "open",
        createdAt: new Date().toISOString(),
      })
      .returning();
    res.status(201).json(await openingView(db, row!));
  });

  router.get("/:id", async (req, res) => {
    res.json(await openingView(db, await getOpening(db, req.params.id)));
  });

  router.get("/:id/applications", async (req, res) => {
    const opening = await getOpening(db, req.params.id);
    const rows = await db
      .select()
      .from(applications)
      .where(eq(applications.openingId, opening.id))
      .orderBy(asc(applications.createdAt), asc(applications.id));
    res.json(await applicationViews(db, rows));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["manager"], "change a role");
    const existing = await getOpening(db, req.params.id);
    const body = parseBody(openingUpdateSchema, req.body);
    const changes = Object.fromEntries(
      Object.entries(body).filter(([, v]) => v !== undefined),
    ) as Partial<typeof body>;
    if (Object.keys(changes).length > 0) {
      await db.update(openings).set(changes).where(eq(openings.id, existing.id));
      await syncFilled(db, existing.id);
    }
    res.json(await openingView(db, await getOpening(db, existing.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"], "delete a role");
    const existing = await getOpening(db, req.params.id);
    const [child] = await db
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.openingId, existing.id))
      .limit(1);
    if (child) throw conflict("This role still has applications, so it can't be deleted");
    await db.delete(openings).where(eq(openings.id, existing.id));
    res.status(204).end();
  });

  for (const [move, rule] of Object.entries(moves) as [OpeningMove, MoveRule][]) {
    router.post(`/:id/${move}`, async (req, res) => {
      requireRole(req, rule.roles, rule.what);
      const existing = await getOpening(db, req.params.id);
      const status = existing.status as OpeningStatus;
      if (!rule.from.includes(status)) {
        throw conflict(`A role that is ${status} can't be moved with ${move}`);
      }
      if (move === "fill") {
        const view = await openingView(db, existing);
        if (view.hiredCount < 1) {
          throw conflict("A role can be marked filled only once someone has been hired for it");
        }
      }
      await db.update(openings).set({ status: rule.to }).where(eq(openings.id, existing.id));
      res.json(await openingView(db, await getOpening(db, existing.id)));
    });
  }

  return router;
}
