import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licenceSeats, licences } from "../db/schema.ts";
import { licenceInput, licencePatch } from "../shared/licences.ts";
import { ApiError, parseWith, requireIt } from "./http.ts";
import { licenceColumns, seatColumns } from "./views.ts";

export function licencesRouter(db: Db): Router {
  const router = Router();

  async function view(id: string) {
    const [row] = await db.select(licenceColumns).from(licences).where(eq(licences.id, id));
    if (!row) throw new ApiError(404, "no such licence");
    return row;
  }

  async function seatsUsed(id: string): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, id));
    return Number(row?.n ?? 0);
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select(licenceColumns).from(licences).orderBy(licences.product, licences.id));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseWith(licenceInput, req.body ?? {});
    const id = randomUUID();
    await db.insert(licences).values({
      id,
      product: input.product,
      vendorUrl: input.vendorUrl ?? null,
      seats: input.seats,
      expiresOn: input.expiresOn ?? null,
    });
    res.status(201).json(await view(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await view(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = req.params.id;
    await view(id);
    const input = parseWith(licencePatch, req.body ?? {});
    if (input.seats !== undefined && input.seats < (await seatsUsed(id))) {
      throw new ApiError(409, "fewer seats than are in use");
    }
    const set: Partial<typeof licences.$inferInsert> = {};
    if (input.product !== undefined) set.product = input.product;
    if (input.vendorUrl !== undefined) set.vendorUrl = input.vendorUrl;
    if (input.seats !== undefined) set.seats = input.seats;
    if (input.expiresOn !== undefined) set.expiresOn = input.expiresOn;
    if (Object.keys(set).length > 0) {
      await db.update(licences).set(set).where(eq(licences.id, id));
    }
    res.json(await view(id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = req.params.id;
    await view(id);
    await db.delete(licenceSeats).where(eq(licenceSeats.licenceId, id));
    await db.delete(licences).where(eq(licences.id, id));
    res.status(204).end();
  });

  router.get("/:id/licence-seats", async (req, res) => {
    const id = req.params.id;
    await view(id);
    res.json(await db.select(seatColumns).from(licenceSeats).where(eq(licenceSeats.licenceId, id)));
  });

  return router;
}
