import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licenceSeats, licences } from "../db/schema.ts";
import { licenceCreate, licenceUpdate } from "../shared/licences.ts";
import { conflict, notFound, parseBody, requireIt } from "./http.ts";
import { findLicence, licenceColumns, seatColumns } from "./queries.ts";

export function licencesRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db
      .select(licenceColumns)
      .from(licences)
      .orderBy(asc(sql`lower(${licences.product})`), asc(licences.id));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(licenceCreate, req.body);
    const id = randomUUID();
    await db.insert(licences).values({
      id,
      product: input.product,
      vendorUrl: input.vendorUrl ?? null,
      seats: input.seats,
      expiresOn: input.expiresOn ?? null,
    });
    res.status(201).json(await findLicence(db, id));
  });

  router.get("/:id", async (req, res) => {
    const row = await findLicence(db, req.params.id);
    if (!row) throw notFound("Licence");
    res.json(row);
  });

  router.get("/:id/licence-seats", async (req, res) => {
    if (!(await findLicence(db, req.params.id))) throw notFound("Licence");
    const rows = await db
      .select(seatColumns)
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, req.params.id))
      .orderBy(asc(licenceSeats.createdAt), asc(licenceSeats.id));
    res.json(rows);
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const existing = await findLicence(db, req.params.id);
    if (!existing) throw notFound("Licence");
    const input = parseBody(licenceUpdate, req.body);
    if (input.seats !== undefined && input.seats < existing.seatsUsed) {
      throw conflict(`${existing.seatsUsed} seats are in use; the count can't go below that`);
    }
    const changes: Partial<typeof licences.$inferInsert> = {};
    if (input.product !== undefined) changes.product = input.product;
    if (input.seats !== undefined) changes.seats = input.seats;
    if (input.vendorUrl !== undefined) changes.vendorUrl = input.vendorUrl;
    if (input.expiresOn !== undefined) changes.expiresOn = input.expiresOn;
    if (Object.keys(changes).length > 0) {
      await db.update(licences).set(changes).where(eq(licences.id, existing.id));
    }
    res.json(await findLicence(db, existing.id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const existing = await findLicence(db, req.params.id);
    if (!existing) throw notFound("Licence");
    // Its seats go with it (cascade).
    await db.delete(licences).where(eq(licences.id, existing.id));
    res.status(204).end();
  });

  return router;
}
