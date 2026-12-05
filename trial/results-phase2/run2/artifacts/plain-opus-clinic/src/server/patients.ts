import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients, type PatientRow } from "../db/schema.ts";
import { patientCreateSchema, patientUpdateSchema, type Patient } from "../shared/patients.ts";
import { HttpError, parseBody, requireRole } from "./http.ts";

export function toPatient(row: PatientRow): Patient {
  return {
    id: row.id,
    fullName: row.fullName,
    phone: row.phone,
    email: row.email ?? null,
    notes: row.notes ?? null,
  };
}

export function patientsRouter(db: Db) {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(patients).where(eq(patients.id, id));
    if (!row) throw new HttpError(404, `No patient with id ${id}`);
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(patients).orderBy(asc(patients.fullName), asc(patients.id));
    res.json(rows.map(toPatient));
  });

  router.get("/:id", async (req, res) => {
    res.json(toPatient(await find(req.params.id)));
  });

  // Patients register themselves on the desk tablet: anyone may add one.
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
    res.status(201).json(toPatient(row!));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"], "change a patient");
    await find(req.params.id);
    const patch = parseBody(patientUpdateSchema, req.body);
    const values = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (Object.keys(values).length === 0) {
      res.json(toPatient(await find(req.params.id)));
      return;
    }
    const [row] = await db.update(patients).set(values).where(eq(patients.id, req.params.id)).returning();
    res.json(toPatient(row!));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"], "remove a patient");
    await find(req.params.id);
    const [used] = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.patientId, req.params.id))
      .limit(1);
    if (used) throw new HttpError(409, "This patient has appointments and cannot be removed");
    await db.delete(patients).where(eq(patients.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
