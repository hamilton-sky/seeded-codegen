import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Db } from "../db/client.ts";
import { signups, volunteers } from "../db/schema.ts";
import { volunteerInput } from "../shared/volunteers.ts";
import {
  caller,
  conflict,
  forbidden,
  notFound,
  parseBody,
  requireCoordinator,
  requireUser,
  serialize,
} from "./http.ts";
import { signupJson, volunteerViews } from "./views.ts";

export function volunteersRouter(db: Db): Router {
  const router = Router();

  async function findVolunteer(id: string) {
    const [row] = await db.select().from(volunteers).where(eq(volunteers.id, id));
    if (!row) throw notFound("volunteer not found");
    return row;
  }

  async function assertUserNameFree(userName: string, exceptId?: string) {
    const [taken] = await db
      .select({ id: volunteers.id })
      .from(volunteers)
      .where(eq(volunteers.userName, userName));
    if (taken && taken.id !== exceptId) throw conflict("that user name is already taken");
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(volunteers).orderBy(asc(volunteers.fullName));
    res.json(await volunteerViews(db, rows));
  });

  router.get("/:id", async (req, res) => {
    const row = await findVolunteer(req.params.id);
    const [view] = await volunteerViews(db, [row]);
    res.json(view);
  });

  router.get("/:id/signups", async (req, res) => {
    const row = await findVolunteer(req.params.id);
    const rows = await db.select().from(signups).where(eq(signups.volunteerId, row.id));
    res.json(rows.map((r) => signupJson(r)));
  });

  router.post("/", async (req, res) => {
    const who = requireUser(req);
    const body = typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {};
    if (!caller(req).coordinator && body.userName !== who) {
      throw forbidden("you may only add yourself, under your own user name");
    }
    const input = parseBody(volunteerInput, req.body);
    const view = await serialize(async () => {
      await assertUserNameFree(input.userName);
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
      const [v] = await volunteerViews(db, [row]);
      return v;
    });
    res.status(201).json(view);
  });

  router.patch("/:id", async (req, res) => {
    requireCoordinator(req);
    const view = await serialize(async () => {
      const row = await findVolunteer(req.params.id);
      const input = parseBody(volunteerInput.partial(), req.body);
      if (input.userName !== undefined) await assertUserNameFree(input.userName, row.id);
      const patch: Partial<typeof volunteers.$inferInsert> = {};
      if (input.fullName !== undefined) patch.fullName = input.fullName;
      if (input.phone !== undefined) patch.phone = input.phone;
      if (input.email !== undefined) patch.email = input.email ?? null;
      if (input.userName !== undefined) patch.userName = input.userName;
      if (Object.keys(patch).length > 0) {
        await db.update(volunteers).set(patch).where(eq(volunteers.id, row.id));
      }
      const [v] = await volunteerViews(db, [await findVolunteer(row.id)]);
      return v;
    });
    res.json(view);
  });

  router.delete("/:id", async (req, res) => {
    requireCoordinator(req);
    await serialize(async () => {
      const row = await findVolunteer(req.params.id);
      await db.delete(signups).where(eq(signups.volunteerId, row.id));
      await db.delete(volunteers).where(eq(volunteers.id, row.id));
    });
    res.status(204).end();
  });

  return router;
}
