import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { appointments, practitioners } from "../db/schema.ts";
import {
  practitionerCreateSchema,
  practitionerUpdateSchema,
} from "../shared/practitioners.ts";
import { HttpError, parseBody, requireRole } from "./http.ts";

export function practitionersRouter(db: Db): Router {
  const router = Router();

  async function find(id: string) {
    const [row] = await db.select().from(practitioners).where(eq(practitioners.id, id));
    if (!row) throw new HttpError(404, `Practitioner ${id} not found`);
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db
      .select()
      .from(practitioners)
      .orderBy(asc(practitioners.fullName), asc(practitioners.id));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    requireRole(req, ["manager"]);
    const input = parseBody(practitionerCreateSchema, req.body);
    const [row] = await db
      .insert(practitioners)
      .values({ id: randomUUID(), ...input })
      .returning();
    res.status(201).json(row);
  });

  router.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    await find(req.params.id);
    const input = parseBody(practitionerUpdateSchema, req.body);
    if (Object.keys(input).length === 0) {
      res.json(await find(req.params.id));
      return;
    }
    const [row] = await db
      .update(practitioners)
      .set(input)
      .where(eq(practitioners.id, req.params.id))
      .returning();
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, ["manager"]);
    await find(req.params.id);
    const [used] = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(eq(appointments.practitionerId, req.params.id))
      .limit(1);
    if (used) {
      throw new HttpError(409, "This practitioner has appointments and cannot be removed");
    }
    await db.delete(practitioners).where(eq(practitioners.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
