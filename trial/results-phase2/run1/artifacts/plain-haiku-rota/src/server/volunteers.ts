import { randomUUID } from "node:crypto";
import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { signups, volunteers } from "../db/schema.ts";
import { volunteerCreate, volunteerPatch } from "../shared/volunteer.ts";
import { signupView, volunteerView, volunteerViews } from "./views.ts";
import { forbidden, notFound, parseBody, requireCaller, requireCoordinator, conflict } from "./http.ts";

export function volunteersRouter(db: Db): Router {
  const router = Router();

  async function findVolunteer(id: string) {
    const [row] = await db.select().from(volunteers).where(eq(volunteers.id, id));
    if (!row) throw notFound("volunteer not found");
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(volunteers).orderBy(volunteers.fullName);
    res.json(await volunteerViews(db, rows));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const input = parseBody(volunteerCreate, req.body);
    if (!caller.coordinator && input.userName !== caller.userId) {
      throw forbidden("you may only add yourself, under your own user name");
    }
    const [taken] = await db.select({ id: volunteers.id }).from(volunteers).where(eq(volunteers.userName, input.userName));
    if (taken) throw conflict("that user name is already taken");

    const id = randomUUID();
    await db.insert(volunteers).values({
      id,
      fullName: input.fullName,
      phone: input.phone,
      email: input.email ?? null,
      userName: input.userName,
    });
    const row = await findVolunteer(id);
    res.status(201).json(await volunteerView(db, row));
  });

  router.get("/:id", async (req, res) => {
    const row = await findVolunteer(req.params.id);
    res.json(await volunteerView(db, row));
  });

  router.patch("/:id", async (req, res) => {
    requireCoordinator(req);
    const row = await findVolunteer(req.params.id);
    const input = parseBody(volunteerPatch, req.body);
    if (input.userName !== undefined && input.userName !== row.userName) {
      const [taken] = await db
        .select({ id: volunteers.id })
        .from(volunteers)
        .where(eq(volunteers.userName, input.userName));
      if (taken) throw conflict("that user name is already taken");
    }
    const changes: Partial<typeof volunteers.$inferInsert> = {};
    if (input.fullName !== undefined) changes.fullName = input.fullName;
    if (input.phone !== undefined) changes.phone = input.phone;
    if (input.userName !== undefined) changes.userName = input.userName;
    if (input.email !== undefined) changes.email = input.email ?? null;
    if (Object.keys(changes).length > 0) {
      await db.update(volunteers).set(changes).where(eq(volunteers.id, row.id));
    }
    res.json(await volunteerView(db, await findVolunteer(row.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireCoordinator(req);
    const row = await findVolunteer(req.params.id);
    // Removing a volunteer removes their sign-ups too.
    await db.transaction(async (tx) => {
      await tx.delete(signups).where(eq(signups.volunteerId, row.id));
      await tx.delete(volunteers).where(eq(volunteers.id, row.id));
    });
    res.status(204).end();
  });

  router.get("/:id/signups", async (req, res) => {
    const row = await findVolunteer(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.volunteerId, row.id));
    res.json(rows.map(signupView));
  });

  return router;
}
