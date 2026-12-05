import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, practitioners, type PractitionerRow } from "../db/schema.ts";
import { practitionerCreateSchema, practitionerUpdateSchema, type Practitioner } from "../shared/practitioners.ts";
import { HttpError, parseBody, requireRole } from "./http.ts";

export function toPractitioner(row: PractitionerRow): Practitioner {
  return {
    id: row.id,
    fullName: row.fullName,
    specialty: row.specialty as Practitioner["specialty"],
    phone: row.phone,
  };
}

export function practitionersRouter(db: Db) {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(practitioners).where(eq(practitioners.id, id));
    if (!row) throw new HttpError(404, `No practitioner with id ${id}`);
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(practitioners).orderBy(asc(practitioners.fullName), asc(practitioners.id));
    res.json(rows.map(toPractitioner));
  });

  router.get("/:id", async (req, res) => {
    res.json(toPractitioner(await find(req.params.id)));
  });

  router.post("/", async (req, res) => {
    requireRole(req, ["manager"], "add a practitioner");
    const input = parseBody(practitionerCreateSchema, req.body);
    const [row] = await db
      .insert(practitioners)
      .values({ id: randomUUID(), ...input })
      .returning();
    res.status(201).json(toPractitioner(row!));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["manager"], "change a practitioner");
    await find(req.params.id);
    const patch = parseBody(practitionerUpdateSchema, req.body);
    const values = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (Object.keys(values).length === 0) {
      res.json(toPractitioner(await find(req.params.id)));
      return;
    }
    const [row] = await db.update(practitioners).set(values).where(eq(practitioners.id, req.params.id)).returning();
    res.json(toPractitioner(row!));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"], "remove a practitioner");
    await find(req.params.id);
    const [used] = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practitionerId, req.params.id))
      .limit(1);
    if (used) throw new HttpError(409, "This practitioner has appointments and cannot be removed");
    await db.delete(practitioners).where(eq(practitioners.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
