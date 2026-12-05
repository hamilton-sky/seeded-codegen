import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients } from "../db/schema.ts";
import { patientCreateSchema, patientUpdateSchema } from "../shared/patients.ts";
import { HttpError, parseBody, requireRole } from "./http.ts";

export function patientsRouter(db: Db): Router {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(patients).where(eq(patients.id, id));
    if (!row) throw new HttpError(404, `Patient ${id} not found`);
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db
      .select()
      .from(patients)
      .orderBy(asc(patients.fullName), asc(patients.id));
    res.json(rows);
  });

  // Patients register themselves at the desk: anyone may add one.
  router.post("/", async (req, res) => {
    const input = parseBody(patientCreateSchema, req.body);
    const [row] = await db
      .insert(patients)
      .values({
        id: randomUUID(),
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ?? null,
        notes: input.notes ?? null,
      })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"]);
    await find(req.params.id);
    const input = parseBody(patientUpdateSchema, req.body);
    const changes = Object.fromEntries(
      Object.entries(input).filter(([, v]) => v !== undefined),
    );
    if (Object.keys(changes).length === 0) {
      res.json(await find(req.params.id));
      return;
    }
    const [row] = await db
      .update(patients)
      .set(changes)
      .where(eq(patients.id, req.params.id))
      .returning();
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    await find(req.params.id);
    const [used] = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.patientId, req.params.id))
      .limit(1);
    if (used) {
      throw new HttpError(409, "This patient has appointments and cannot be removed");
    }
    await db.delete(patients).where(eq(patients.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
