import express from "express";
import type { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, practitioners } from "../db/schema.ts";
import { practitionerCreate, practitionerUpdate } from "../shared/practitioners.ts";
import { HttpError, newId, parseBody, requireRole } from "./http.ts";

export function practitionersRouter(db: Db): Router {
  const r = express.Router();

  async function find(id: string) {
    const [row] = await db.select().from(practitioners).where(eq(practitioners.id, id));
    if (!row) throw new HttpError(404, `No practitioner with id ${id}`);
    return row;
  }

  r.get("/", async (_req, res) => {
    res.json(await db.select().from(practitioners).orderBy(asc(practitioners.fullName), asc(practitioners.id)));
  });

  r.post("/", async (req, res) => {
    requireRole(req, ["manager"]);
    const data = parseBody(practitionerCreate, req.body);
    const [row] = await db
      .insert(practitioners)
      .values({ id: newId(), ...data })
      .returning();
    res.status(201).json(row);
  });

  r.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  r.patch("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const current = await find(req.params.id);
    const data = parseBody(practitionerUpdate, req.body);
    if (Object.keys(data).length === 0) {
      res.json(current);
      return;
    }
    const [row] = await db.update(practitioners).set(data).where(eq(practitioners.id, current.id)).returning();
    res.json(row);
  });

  r.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    const current = await find(req.params.id);
    const used = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practitionerId, current.id))
      .limit(1);
    if (used.length > 0) {
      throw new HttpError(409, "This practitioner has appointments and cannot be removed");
    }
    await db.delete(practitioners).where(eq(practitioners.id, current.id));
    res.status(204).end();
  });

  return r;
}
