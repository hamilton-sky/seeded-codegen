import { asc, count, eq } from "drizzle-orm";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { appointments, practitioners } from "../db/schema.ts";
import { practitionerCreate, practitionerPatch } from "../shared/practitioners.ts";
import { HttpError, paging, parseBody, requireUser } from "./http.ts";
import { serialized } from "./lock.ts";

type Row = typeof practitioners.$inferSelect;

export function practitionerJson(r: Row) {
  return { id: r.id, fullName: r.fullName, specialty: r.specialty, phone: r.phone };
}

async function findOne(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(practitioners).where(eq(practitioners.id, id));
  if (!row) throw new HttpError(404, "practitioner not found");
  return row;
}

export function practitionersRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const { limit, offset } = paging(req);
    const [items, totals] = await Promise.all([
      db
        .select()
        .from(practitioners)
        .orderBy(asc(practitioners.fullName), asc(practitioners.id))
        .limit(limit)
        .offset(offset),
      db.select({ total: count() }).from(practitioners),
    ]);
    res.json({ items: items.map(practitionerJson), total: Number(totals[0]?.total ?? 0) });
  });

  router.post("/", async (req, res) => {
    requireUser(req, ["manager"]);
    const body = parseBody(practitionerCreate, req.body);
    const row = await serialized(async () => {
      const [created] = await db
        .insert(practitioners)
        .values({ id: randomUUID(), fullName: body.fullName, specialty: body.specialty, phone: body.phone })
        .returning();
      return created;
    });
    res.status(201).json(practitionerJson(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(practitionerJson(await findOne(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireUser(req, ["manager"]);
    const current = await findOne(db, req.params.id);
    const body = parseBody(practitionerPatch, req.body);
    const set: Partial<typeof practitioners.$inferInsert> = {};
    if (body.fullName !== undefined) set.fullName = body.fullName;
    if (body.specialty !== undefined) set.specialty = body.specialty;
    if (body.phone !== undefined) set.phone = body.phone;
    const row = await serialized(async () => {
      if (Object.keys(set).length === 0) return current;
      const [updated] = await db.update(practitioners).set(set).where(eq(practitioners.id, current.id)).returning();
      return updated;
    });
    res.json(practitionerJson(row));
  });

  router.delete("/:id", async (req, res) => {
    requireUser(req, ["manager"]);
    await findOne(db, req.params.id);
    await serialized(async () => {
      const current = await findOne(db, req.params.id);
      const [booked] = await db
        .select({ total: count() })
        .from(appointments)
        .where(eq(appointments.practitionerId, current.id));
      if (Number(booked?.total ?? 0) > 0) {
        throw new HttpError(409, "this practitioner has appointments and cannot be removed");
      }
      await db.delete(practitioners).where(eq(practitioners.id, current.id));
    });
    res.status(204).end();
  });

  return router;
}
