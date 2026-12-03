import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { applications, openings } from "../db/schema.ts";
import { openingCreateSchema, openingUpdateSchema, type Opening, type OpeningAction } from "../shared/openings.ts";
import { conflict, handle, notFound, param, parseBody, queryString, requireRole, serialized } from "./http.ts";
import { listApplications, loadOpening, openingsWithCounts } from "./store.ts";
import type { StaffRole } from "../shared/users.ts";

const moves: Record<OpeningAction, { roles: StaffRole[]; from: Opening["status"][]; to: Opening["status"] }> = {
  hold: { roles: ["recruiter", "manager"], from: ["open"], to: "on-hold" },
  resume: { roles: ["recruiter", "manager"], from: ["on-hold"], to: "open" },
  fill: { roles: ["manager"], from: ["open", "on-hold"], to: "filled" },
  close: { roles: ["manager"], from: ["open", "on-hold", "filled"], to: "closed" },
  reopen: { roles: ["manager"], from: ["closed"], to: "open" },
};

export function openingsRouter(db: Db): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (req, res) => {
      const filters: SQL[] = [];
      const department = queryString(req, "department");
      const status = queryString(req, "status");
      const location = queryString(req, "location");
      if (department !== undefined && department !== "") filters.push(eq(openings.department, department));
      if (status !== undefined && status !== "") filters.push(eq(openings.status, status));
      if (location !== undefined && location !== "") filters.push(eq(openings.location, location));
      const rows = await db
        .select()
        .from(openings)
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(asc(openings.createdAt), asc(openings.id));
      res.json(await openingsWithCounts(db, rows));
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      requireRole(req, ["manager"], "open roles");
      const input = parseBody(openingCreateSchema, req.body);
      const id = randomUUID();
      await db.insert(openings).values({
        id,
        title: input.title,
        department: input.department,
        location: input.location,
        headcount: input.headcount,
        closesOn: input.closesOn ?? null,
        status: "open",
      });
      res.status(201).json(await loadOpening(db, id));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const o = await loadOpening(db, param(req, "id"));
      if (!o) throw notFound("Role not found");
      res.json(o);
    }),
  );

  router.get(
    "/:id/applications",
    handle(async (req, res) => {
      const id = param(req, "id");
      const o = await loadOpening(db, id);
      if (!o) throw notFound("Role not found");
      const { items } = await listApplications(db, eq(applications.openingId, id));
      res.json(items);
    }),
  );

  router.patch(
    "/:id",
    handle(async (req, res) => {
      requireRole(req, ["manager"], "change roles");
      const id = param(req, "id");
      const result = await serialized(async () => {
        const current = await loadOpening(db, id);
        if (!current) throw notFound("Role not found");
        const input = parseBody(openingUpdateSchema, req.body);
        const set: Partial<typeof openings.$inferInsert> = {};
        if (input.title !== undefined) set.title = input.title;
        if (input.department !== undefined) set.department = input.department;
        if (input.location !== undefined) set.location = input.location;
        if (input.headcount !== undefined) set.headcount = input.headcount;
        if (input.closesOn !== undefined) set.closesOn = input.closesOn;
        if (input.headcount !== undefined && input.headcount <= current.hiredCount && current.status === "open") {
          set.status = "filled";
        }
        if (Object.keys(set).length) await db.update(openings).set(set).where(eq(openings.id, id));
        return loadOpening(db, id);
      });
      res.json(result);
    }),
  );

  router.delete(
    "/:id",
    handle(async (req, res) => {
      requireRole(req, ["manager"], "delete roles");
      const id = param(req, "id");
      await serialized(async () => {
        const current = await loadOpening(db, id);
        if (!current) throw notFound("Role not found");
        if (current.applicationCount > 0) throw conflict("A role that still has applications can't be deleted");
        await db.delete(openings).where(eq(openings.id, id));
      });
      res.status(204).end();
    }),
  );

  for (const action of Object.keys(moves) as OpeningAction[]) {
    const move = moves[action];
    router.post(
      `/:id/${action}`,
      handle(async (req, res) => {
        requireRole(req, move.roles, `${action} roles`);
        const id = param(req, "id");
        const result = await serialized(async () => {
          const current = await loadOpening(db, id);
          if (!current) throw notFound("Role not found");
          if (!move.from.includes(current.status)) {
            throw conflict(`Can't ${action} a role that is ${current.status}`);
          }
          if (action === "fill" && current.hiredCount < 1) {
            throw conflict("A role can be marked filled only once someone has been hired for it");
          }
          await db.update(openings).set({ status: move.to }).where(eq(openings.id, id));
          return loadOpening(db, id);
        });
        res.json(result);
      }),
    );
  }

  return router;
}
