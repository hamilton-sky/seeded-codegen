import { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licences, licenceSeats } from "../db/schema.ts";
import { licenceCreate, licenceUpdate } from "../shared/licences.ts";
import { HttpError, idParam, parse, requireIt } from "./http.ts";
import { licenceCols, loadLicence } from "./views.ts";

async function mustLicence(db: Db, id: string) {
  const row = await loadLicence(db, id);
  if (!row) throw new HttpError(404, "no such licence");
  return row;
}

export function licencesRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json(await db.select(licenceCols).from(licences).orderBy(licences.product));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const body = parse(licenceCreate, req.body ?? {});
    const id = randomUUID();
    await db.insert(licences).values({
      id,
      product: body.product,
      vendorUrl: body.vendorUrl ?? null,
      seats: body.seats,
      expiresOn: body.expiresOn ?? null,
    });
    res.status(201).json(await loadLicence(db, id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await mustLicence(db, idParam(req.params.id)));
  });

  router.get("/:id/licence-seats", async (req, res) => {
    const id = idParam(req.params.id);
    await mustLicence(db, id);
    res.json(await db.select().from(licenceSeats).where(eq(licenceSeats.licenceId, id)));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    const cur = await mustLicence(db, id);
    const body = parse(licenceUpdate, req.body ?? {});
    if (body.seats !== undefined && body.seats < cur.seatsUsed) {
      throw new HttpError(409, "seats cannot be lower than the seats in use");
    }
    await db
      .update(licences)
      .set({
        product: body.product ?? cur.product,
        vendorUrl: body.vendorUrl !== undefined ? body.vendorUrl : cur.vendorUrl,
        seats: body.seats ?? cur.seats,
        expiresOn: body.expiresOn !== undefined ? body.expiresOn : cur.expiresOn,
      })
      .where(eq(licences.id, id));
    res.json(await loadLicence(db, id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    await mustLicence(db, id);
    // Its seats go with it (ON DELETE CASCADE).
    await db.delete(licences).where(eq(licences.id, id));
    res.status(204).end();
  });

  return router;
}
