import express from "express";
import type { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, patients } from "../db/schema.ts";
import { patientCreate, patientUpdate } from "../shared/patients.ts";
import { HttpError, newId, parseBody, requireRole } from "./http.ts";

export function patientsRouter(db: Db): Router {
  const r = express.Router();

  async function find(id: string) {
    const [row] = await db.select().from(patients).where(eq(patients.id, id));
    if (!row) throw new HttpError(404, `No patient with id ${id}`);
    return row;
  }

  r.get("/", async (_req, res) => {
    res.json(await db.select().from(patients).orderBy(asc(patients.fullName), asc(patients.id)));
  });

  // Patients register themselves at the desk: anyone may add one.
  r.post("/", async (req, res) => {
    const data = parseBody(patientCreate, req.body);
    const [row] = await db
      .insert(patients)
      .values({
        id: newId(),
        fullName: data.fullName,
        phone: data.phone,
        email: data.email ?? null,
        notes: data.notes ?? null,
      })
      .returning();
    res.status(201).json(row);
  });

  r.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  r.patch("/:id", async (req, res) => {
    requireRole(req, ["reception", "manager"]);
    const current = await find(req.params.id);
    const data = parseBody(patientUpdate, req.body);
    if (Object.keys(data).length === 0) {
      res.json(current);
      return;
    }
    const [row] = await db.update(patients).set(data).where(eq(patients.id, current.id)).returning();
    res.json(row);
  });

  r.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const current = await find(req.params.id);
    const used = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.patientId, current.id))
      .limit(1);
    if (used.length > 0) {
      throw new HttpError(409, "This patient has appointments and cannot be removed");
    }
    await db.delete(patients).where(eq(patients.id, current.id));
    res.status(204).end();
  });

  return r;
}
