import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { signups, volunteers } from "../db/schema.ts";
import { volunteerCreateSchema, volunteerUpdateSchema } from "../shared/volunteers.ts";
import { conflict, exclusive, handle, HttpError, notFound, parseBody, requireCoordinator, requireUser } from "./http.ts";
import { findVolunteer, signupView, volunteerView, volunteerViews } from "./views.ts";

export function volunteersRouter(db: Db): Router {
  const router = Router();

  router.get(
    "/",
    handle(async (_req, res) => {
      const rows = await db.select().from(volunteers).orderBy(asc(volunteers.fullName), asc(volunteers.createdAt));
      res.json(await volunteerViews(db, rows));
    }),
  );

  router.post(
    "/",
    handle(async (req, res) => {
      const who = requireUser(req);
      const input = parseBody(volunteerCreateSchema, req.body);
      if (!who.coordinator && input.userName !== who.userId) {
        throw new HttpError(403, "You may only add yourself, under your own user name");
      }
      const row = await exclusive(async () => {
        const [taken] = await db.select().from(volunteers).where(eq(volunteers.userName, input.userName));
        if (taken) throw conflict(`The user name "${input.userName}" is already taken`);
        const [created] = await db
          .insert(volunteers)
          .values({
            id: randomUUID(),
            fullName: input.fullName,
            phone: input.phone,
            email: input.email ?? null,
            userName: input.userName,
          })
          .returning();
        return created!;
      });
      res.status(201).json(await volunteerView(db, row));
    }),
  );

  router.get(
    "/:id",
    handle(async (req, res) => {
      const row = await findVolunteer(db, String(req.params.id));
      if (!row) throw notFound("Volunteer not found");
      res.json(await volunteerView(db, row));
    }),
  );

  router.get(
    "/:id/signups",
    handle(async (req, res) => {
      const row = await findVolunteer(db, String(req.params.id));
      if (!row) throw notFound("Volunteer not found");
      const rows = await db.select().from(signups).where(eq(signups.volunteerId, row.id)).orderBy(asc(signups.createdAt));
      res.json(rows.map(signupView));
    }),
  );

  router.patch(
    "/:id",
    handle(async (req, res) => {
      requireCoordinator(req);
      const id = String(req.params.id);
      if (!(await findVolunteer(db, id))) throw notFound("Volunteer not found");
      const input = parseBody(volunteerUpdateSchema, req.body);
      const row = await exclusive(async () => {
        if (input.userName !== undefined) {
          const [taken] = await db
            .select()
            .from(volunteers)
            .where(and(eq(volunteers.userName, input.userName), ne(volunteers.id, id)));
          if (taken) throw conflict(`The user name "${input.userName}" is already taken`);
        }
        const changes: Partial<typeof volunteers.$inferInsert> = {};
        if (input.fullName !== undefined) changes.fullName = input.fullName;
        if (input.phone !== undefined) changes.phone = input.phone;
        if (input.email !== undefined) changes.email = input.email;
        if (input.userName !== undefined) changes.userName = input.userName;
        if (Object.keys(changes).length > 0) {
          await db.update(volunteers).set(changes).where(eq(volunteers.id, id));
        }
        const updated = await findVolunteer(db, id);
        if (!updated) throw notFound("Volunteer not found");
        return updated;
      });
      res.json(await volunteerView(db, row));
    }),
  );

  router.delete(
    "/:id",
    handle(async (req, res) => {
      requireCoordinator(req);
      const id = String(req.params.id);
      await exclusive(async () => {
        if (!(await findVolunteer(db, id))) throw notFound("Volunteer not found");
        await db.delete(signups).where(eq(signups.volunteerId, id));
        await db.delete(volunteers).where(eq(volunteers.id, id));
      });
      res.status(204).end();
    }),
  );

  return router;
}
