import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licences, licenceSeats } from "../db/schema.ts";
import { licenceCreateSchema, licenceUpdateSchema, type Licence } from "../shared/licences.ts";
import { conflict, notFound, param, parseBody, requireIt } from "./http.ts";

function licenceColumns() {
  return {
    id: licences.id,
    product: licences.product,
    vendorUrl: licences.vendorUrl,
    seats: licences.seats,
    expiresOn: licences.expiresOn,
    seatsUsed: sql<number>`(select count(*)::int from "licence_seats" s where s."licence_id" = "licences"."id")`,
  };
}

export async function findLicence(db: Db, id: string): Promise<Licence | undefined> {
  const [row] = await db.select(licenceColumns()).from(licences).where(eq(licences.id, id));
  return row;
}

export function licencesRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (_req, res) => {
    res.json(await db.select(licenceColumns()).from(licences).orderBy(asc(licences.seq)));
  });

  r.get("/:id", async (req, res) => {
    const row = await findLicence(db, param(req, "id"));
    if (!row) throw notFound("Licence not found");
    res.json(row);
  });

  r.get("/:id/licence-seats", async (req, res) => {
    const id = param(req, "id");
    if (!(await findLicence(db, id))) throw notFound("Licence not found");
    const rows = await db
      .select({ id: licenceSeats.id, licenceId: licenceSeats.licenceId, personId: licenceSeats.personId })
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, id))
      .orderBy(asc(licenceSeats.seq));
    res.json(rows);
  });

  r.post("/", requireIt, async (req, res) => {
    const input = parseBody(licenceCreateSchema, req.body);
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

  r.patch("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    const current = await findLicence(db, id);
    if (!current) throw notFound("Licence not found");
    const input = parseBody(licenceUpdateSchema, req.body);
    if (input.seats !== undefined && input.seats < current.seatsUsed) {
      throw conflict(`${current.seatsUsed} seats are in use; the seat count can't go below that`);
    }
    const changes: Partial<typeof licences.$inferInsert> = {};
    if (input.product !== undefined) changes.product = input.product;
    if (input.vendorUrl !== undefined) changes.vendorUrl = input.vendorUrl;
    if (input.seats !== undefined) changes.seats = input.seats;
    if (input.expiresOn !== undefined) changes.expiresOn = input.expiresOn;
    if (Object.keys(changes).length) await db.update(licences).set(changes).where(eq(licences.id, id));
    res.json(await findLicence(db, id));
  });

  r.delete("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    if (!(await findLicence(db, id))) throw notFound("Licence not found");
    // Its seats go with it (ON DELETE CASCADE).
    await db.delete(licences).where(eq(licences.id, id));
    res.status(204).end();
  });

  return r;
}
