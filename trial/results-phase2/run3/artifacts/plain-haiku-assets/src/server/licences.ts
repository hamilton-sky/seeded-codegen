import express from "express";
import { asc, count, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { licenceSeats, licences } from "../db/schema.ts";
import { licenceInput, licencePatch } from "../shared/licences.ts";
import { seatsPerLicence } from "./counts.ts";
import { ApiError, parseBody, requireIt } from "./http.ts";
import { licenceView, seatView, type LicenceRow } from "./views.ts";

export function licencesRouter(db: Db): express.Router {
  const router = express.Router();

  async function findLicence(id: string): Promise<LicenceRow> {
    const [row] = await db.select().from(licences).where(eq(licences.id, id));
    if (!row) throw new ApiError(404, "no such licence");
    return row;
  }

  async function seatsUsed(id: string): Promise<number> {
    const [{ n }] = await db
      .select({ n: count() })
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, id));
    return n;
  }

  router.get("/", async (_req, res) => {
    const rows = await db.select().from(licences).orderBy(asc(licences.seq));
    const used = await seatsPerLicence(db);
    res.json(rows.map((r) => licenceView(r, used.get(r.id) ?? 0)));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(licenceInput, req.body);
    const id = randomUUID();
    await db.insert(licences).values({ id, ...input });
    res.status(201).json(licenceView(await findLicence(id), 0));
  });

  router.get("/:id", async (req, res) => {
    const row = await findLicence(req.params.id);
    res.json(licenceView(row, await seatsUsed(row.id)));
  });

  router.get("/:id/licence-seats", async (req, res) => {
    const row = await findLicence(req.params.id);
    const rows = await db
      .select()
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, row.id))
      .orderBy(asc(licenceSeats.seq));
    res.json(rows.map((r) => seatView(r)));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findLicence(req.params.id);
    const input = parseBody(licencePatch, req.body);
    const used = await seatsUsed(cur.id);
    if ((input.seats ?? cur.seats) < used) throw new ApiError(409, "fewer seats than are in use");
    await db.update(licences).set(input).where(eq(licences.id, cur.id));
    const row = await findLicence(cur.id);
    res.json(licenceView(row, used));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findLicence(req.params.id);
    // Its seats go with it (ON DELETE CASCADE).
    await db.delete(licences).where(eq(licences.id, cur.id));
    res.status(204).end();
  });

  return router;
}
