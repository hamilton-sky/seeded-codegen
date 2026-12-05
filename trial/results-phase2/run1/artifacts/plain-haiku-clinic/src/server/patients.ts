import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, count, eq } from "drizzle-orm";
import { appointments, patients } from "../db/schema.ts";
import { patientInput, patientPatch } from "../shared/patients.ts";
import type { AppContext } from "./context.ts";
import { HttpError, listPage, requireRole } from "./http.ts";

type Row = typeof patients.$inferSelect;

export function toPatient(row: Row) {
  return {
    id: row.id,
    fullName: row.fullName,
    phone: row.phone,
    email: row.email ?? null,
    notes: row.notes ?? null,
  };
}

export function patientsRouter(ctx: AppContext): Router {
  const { db } = ctx;
  const router = Router();

  async function findOr404(id: string): Promise<Row> {
    const [row] = await db.select().from(patients).where(eq(patients.id, id));
    if (!row) throw new HttpError(404, "No patient with that id");
    return row;
  }

  router.get("/", async (req, res) => {
    const { limit, offset } = listPage(req);
    const items = await db
      .select()
      .from(patients)
      .orderBy(asc(patients.fullName), asc(patients.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(patients);
    res.json({ items: items.map(toPatient), total });
  });

  router.get("/:id", async (req, res) => {
    res.json(toPatient(await findOr404(req.params.id)));
  });

  // Patients register themselves at the desk, so anyone may add one.
  router.post("/", async (req, res) => {
    const body = patientInput.parse(req.body ?? {});
    const [row] = await db
      .insert(patients)
      .values({
        id: randomUUID(),
        fullName: body.fullName,
        phone: body.phone,
        email: body.email ?? null,
        notes: body.notes ?? null,
      })
      .returning();
    res.status(201).json(toPatient(row));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"]);
    const id = req.params.id;
    const body = patientPatch.parse(req.body ?? {});
    const row = await ctx.lock(async () => {
      const current = await findOr404(id);
      if (Object.keys(body).length === 0) return current;
      const [updated] = await db.update(patients).set(body).where(eq(patients.id, id)).returning();
      return updated;
    });
    res.json(toPatient(row));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const id = req.params.id;
    await ctx.lock(async () => {
      await findOr404(id);
      const [{ n }] = await db.select({ n: count() }).from(appointments).where(eq(appointments.patientId, id));
      if (n > 0) throw new HttpError(409, "This patient has appointments and cannot be removed");
      await db.delete(patients).where(eq(patients.id, id));
    });
    res.status(204).end();
  });

  return router;
}
