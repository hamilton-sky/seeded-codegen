import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { signups, volunteers } from "../db/schema.ts";
import { volunteerCreate, volunteerUpdate } from "../shared/volunteers.ts";
import { findVolunteer, volunteersOut } from "./data.ts";
import { conflict, exclusive, HttpError, notFound, parseBody, requireCaller, requireCoordinator } from "./http.ts";
import { listSignups } from "./signups.ts";

export function volunteersRouter(db: Db): Router {
  const router = Router();

  async function one(id: string) {
    const row = await findVolunteer(db, id);
    if (!row) throw notFound(`Volunteer ${id} not found`);
    return row;
  }

  async function userNameTaken(userName: string, exceptId?: string) {
    const [row] = await db.select().from(volunteers).where(eq(volunteers.userName, userName));
    return row !== undefined && row.id !== exceptId;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(volunteers).orderBy(asc(volunteers.fullName), asc(volunteers.createdAt));
    res.json(await volunteersOut(db, rows));
  });

  router.post("/", async (req, res) => {
    const caller = requireCaller(req);
    const body = parseBody(volunteerCreate, req.body);
    if (!caller.coordinator && body.userName !== caller.userId) {
      throw new HttpError(403, "You may only add yourself, under your own user name");
    }
    const created = await exclusive(async () => {
      if (await userNameTaken(body.userName)) throw conflict(`User name ${body.userName} is already taken`);
      const [row] = await db
        .insert(volunteers)
        .values({ id: randomUUID(), ...body })
        .returning();
      return row!;
    });
    const [out] = await volunteersOut(db, [created]);
    res.status(201).json(out);
  });

  router.get("/:id", async (req, res) => {
    const [out] = await volunteersOut(db, [await one(req.params.id)]);
    res.json(out);
  });

  router.get("/:id/signups", async (req, res) => {
    await one(req.params.id);
    res.json(await listSignups(db, { volunteerId: req.params.id }));
  });

  router.patch("/:id", async (req, res) => {
    requireCoordinator(req);
    await one(req.params.id);
    const body = parseBody(volunteerUpdate, req.body);
    const changes = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    if (!("email" in (req.body as object))) delete changes.email;
    const updated = await exclusive(async () => {
      if (body.userName !== undefined && (await userNameTaken(body.userName, req.params.id))) {
        throw conflict(`User name ${body.userName} is already taken`);
      }
      if (Object.keys(changes).length === 0) return one(req.params.id);
      const [row] = await db.update(volunteers).set(changes).where(eq(volunteers.id, req.params.id)).returning();
      return row!;
    });
    const [out] = await volunteersOut(db, [updated]);
    res.json(out);
  });

  router.delete("/:id", async (req, res) => {
    requireCoordinator(req);
    await one(req.params.id);
    await exclusive(async () => {
      await db.delete(signups).where(eq(signups.volunteerId, req.params.id));
      await db.delete(volunteers).where(eq(volunteers.id, req.params.id));
    });
    res.status(204).end();
  });

  return router;
}
