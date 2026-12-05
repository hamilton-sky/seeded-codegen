import { randomUUID } from "node:crypto";
import { Router } from "express";
import { asc, count, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licenceSeats, licences } from "../db/schema.ts";
import { licenceCreate, licencePatch, type Licence } from "../shared/licences.ts";
import { conflict, notFound, param, parseBody, requireIt, serialized } from "./http.ts";
import { toSeat } from "./licenceSeats.ts";

type LicenceRow = typeof licences.$inferSelect;

async function withUsed(db: Db, rows: LicenceRow[]): Promise<Licence[]> {
  if (rows.length === 0) return [];
  const used = await db
    .select({ id: licenceSeats.licenceId, n: count() })
    .from(licenceSeats)
    .where(inArray(licenceSeats.licenceId, rows.map((r) => r.id)))
    .groupBy(licenceSeats.licenceId);
  const m = new Map(used.map((u) => [u.id, Number(u.n)]));
  return rows.map((r) => ({
    id: r.id,
    product: r.product,
    vendorUrl: r.vendorUrl,
    seats: r.seats,
    expiresOn: r.expiresOn,
    seatsUsed: m.get(r.id) ?? 0,
  }));
}

export async function findLicence(db: Db, id: string): Promise<LicenceRow | undefined> {
  const [row] = await db.select().from(licences).where(eq(licences.id, id));
  return row;
}

export async function seatsUsed(db: Db, licenceId: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(licenceSeats).where(eq(licenceSeats.licenceId, licenceId));
  return Number(r?.n ?? 0);
}

export function licencesRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(licences).orderBy(asc(licences.seq));
    res.json(await withUsed(db, rows));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(licenceCreate, req.body);
    const [row] = await db
      .insert(licences)
      .values({
        id: randomUUID(),
        product: input.product,
        vendorUrl: input.vendorUrl ?? null,
        seats: input.seats,
        expiresOn: input.expiresOn ?? null,
      })
      .returning();
    res.status(201).json((await withUsed(db, [row!]))[0]);
  });

  router.get("/:id", async (req, res) => {
    const row = await findLicence(db, param(req, "id"));
    if (!row) throw notFound("Licence");
    res.json((await withUsed(db, [row]))[0]);
  });

  router.get("/:id/licence-seats", async (req, res) => {
    const row = await findLicence(db, param(req, "id"));
    if (!row) throw notFound("Licence");
    const rows = await db
      .select()
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, row.id))
      .orderBy(asc(licenceSeats.seq));
    res.json(rows.map(toSeat));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    const saved = await serialized(async () => {
      const row = await findLicence(db, id);
      if (!row) throw notFound("Licence");
      const input = parseBody(licencePatch, req.body);
      const changes: Partial<LicenceRow> = {};
      if (input.product !== undefined) changes.product = input.product;
      if (input.vendorUrl !== undefined) changes.vendorUrl = input.vendorUrl;
      if (input.expiresOn !== undefined) changes.expiresOn = input.expiresOn;
      if (input.seats !== undefined) {
        const used = await seatsUsed(db, id);
        if (input.seats < used) throw conflict(`${used} seats are in use; the count can't go below that`);
        changes.seats = input.seats;
      }
      if (Object.keys(changes).length === 0) return row;
      const [out] = await db.update(licences).set(changes).where(eq(licences.id, id)).returning();
      return out!;
    });
    res.json((await withUsed(db, [saved]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    await serialized(async () => {
      const row = await findLicence(db, id);
      if (!row) throw notFound("Licence");
      await db.delete(licenceSeats).where(eq(licenceSeats.licenceId, id));
      await db.delete(licences).where(eq(licences.id, id));
    });
    res.status(204).end();
  });

  return router;
}
