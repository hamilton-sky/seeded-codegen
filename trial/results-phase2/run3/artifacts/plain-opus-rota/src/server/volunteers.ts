import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { signups, volunteers } from "../db/schema.ts";
import { volunteerCreate, volunteerUpdate } from "../shared/volunteers.ts";
import { HttpError, conflict, coordinator, notFound, parse, signedIn } from "./http.ts";
import { findVolunteer, signupView, volunteerViews } from "./store.ts";

export function volunteersRouter(db: Db): Router {
  const router = Router();

  async function mustFind(id: string) {
    const row = await findVolunteer(db, id);
    if (!row) throw notFound(`No volunteer with id ${id}`);
    return row;
  }

  async function userNameTaken(userName: string, exceptId?: string) {
    const where = exceptId
      ? and(eq(volunteers.userName, userName), ne(volunteers.id, exceptId))
      : eq(volunteers.userName, userName);
    const [row] = await db.select({ id: volunteers.id }).from(volunteers).where(where);
    return Boolean(row);
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(volunteers).orderBy(asc(volunteers.fullName), asc(volunteers.createdAt));
    res.json(await volunteerViews(db, rows));
  });

  router.post("/", async (req, res) => {
    const who = signedIn(req);
    const input = parse(volunteerCreate, req.body);
    if (!who.coordinator && input.userName !== who.userId) {
      throw new HttpError(403, "You may only add yourself, under your own user name");
    }
    if (await userNameTaken(input.userName)) throw conflict(`The user name ${input.userName} is already taken`);
    const [row] = await db
      .insert(volunteers)
      .values({
        id: randomUUID(),
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ?? null,
        userName: input.userName,
      })
      .returning();
    const [view] = await volunteerViews(db, [row!]);
    res.status(201).json(view);
  });

  router.get("/:id", async (req, res) => {
    const row = await mustFind(req.params.id);
    const [view] = await volunteerViews(db, [row]);
    res.json(view);
  });

  router.get("/:id/signups", async (req, res) => {
    await mustFind(req.params.id);
    const rows = await db
      .select()
      .from(signups)
      .where(eq(signups.volunteerId, req.params.id))
      .orderBy(asc(signups.createdAt));
    res.json(rows.map(signupView));
  });

  router.patch("/:id", async (req, res) => {
    coordinator(req);
    const row = await mustFind(req.params.id);
    const input = parse(volunteerUpdate, req.body);
    if (input.userName !== undefined && (await userNameTaken(input.userName, row.id))) {
      throw conflict(`The user name ${input.userName} is already taken`);
    }
    const changes: Partial<typeof volunteers.$inferInsert> = {};
    if (input.fullName !== undefined) changes.fullName = input.fullName;
    if (input.phone !== undefined) changes.phone = input.phone;
    if (input.email !== undefined) changes.email = input.email;
    if (input.userName !== undefined) changes.userName = input.userName;
    const [updated] = Object.keys(changes).length
      ? await db.update(volunteers).set(changes).where(eq(volunteers.id, row.id)).returning()
      : [row];
    const [view] = await volunteerViews(db, [updated!]);
    res.json(view);
  });

  router.delete("/:id", async (req, res) => {
    coordinator(req);
    const row = await mustFind(req.params.id);
    await db.transaction(async (tx) => {
      await tx.delete(signups).where(eq(signups.volunteerId, row.id));
      await tx.delete(volunteers).where(eq(volunteers.id, row.id));
    });
    res.status(204).end();
  });

  return router;
}
