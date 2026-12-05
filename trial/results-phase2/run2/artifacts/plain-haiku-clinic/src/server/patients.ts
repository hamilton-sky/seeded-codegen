import { asc, count, eq } from "drizzle-orm";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { appointments, patients } from "../db/schema.ts";
import { patientCreate, patientPatch } from "../shared/patients.ts";
import { HttpError, paging, parseBody, requireUser } from "./http.ts";
import { serialized } from "./lock.ts";

type Row = typeof patients.$inferSelect;

export function patientJson(r: Row) {
  return { id: r.id, fullName: r.fullName, phone: r.phone, email: r.email ?? null, notes: r.notes ?? null };
}

async function findOne(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(patients).where(eq(patients.id, id));
  if (!row) throw new HttpError(404, "patient not found");
  return row;
}

export function patientsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const { limit, offset } = paging(req);
    const [items, totals] = await Promise.all([
      db.select().from(patients).orderBy(asc(patients.fullName), asc(patients.id)).limit(limit).offset(offset),
      db.select({ total: count() }).from(patients),
    ]);
    res.json({ items: items.map(patientJson), total: Number(totals[0]?.total ?? 0) });
  });

  // Anyone may register a patient at the desk tablet.
  router.post("/", async (req, res) => {
    const body = parseBody(patientCreate, req.body);
    const row = await serialized(async () => {
      const [created] = await db
        .insert(patients)
        .values({
          id: randomUUID(),
          fullName: body.fullName,
          phone: body.phone,
          email: body.email ?? null,
          notes: body.notes ?? null,
        })
        .returning();
      return created;
    });
    res.status(201).json(patientJson(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(patientJson(await findOne(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    requireUser(req, ["reception", "manager"]);
    const current = await findOne(db, req.params.id);
    const body = parseBody(patientPatch, req.body);
    const set: Partial<typeof patients.$inferInsert> = {};
    if (body.fullName !== undefined) set.fullName = body.fullName;
    if (body.phone !== undefined) set.phone = body.phone;
    if (body.email !== undefined) set.email = body.email ?? null;
    if (body.notes !== undefined) set.notes = body.notes ?? null;
    const row = await serialized(async () => {
      if (Object.keys(set).length === 0) return current;
      const [updated] = await db.update(patients).set(set).where(eq(patients.id, current.id)).returning();
      return updated;
    });
    res.json(patientJson(row));
  });

  router.delete("/:id", async (req, res) => {
    requireUser(req, ["manager"]);
    await findOne(db, req.params.id);
    await serialized(async () => {
      const current = await findOne(db, req.params.id);
      const [booked] = await db
        .select({ total: count() })
        .from(appointments)
        .where(eq(appointments.patientId, current.id));
      if (Number(booked?.total ?? 0) > 0) {
        throw new HttpError(409, "this patient has appointments and cannot be removed");
      }
      await db.delete(patients).where(eq(patients.id, current.id));
    });
    res.status(204).end();
  });

  return router;
}
