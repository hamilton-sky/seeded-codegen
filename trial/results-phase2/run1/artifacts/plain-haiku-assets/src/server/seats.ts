import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licenceSeats } from "../db/schema.ts";
import { seatCreate, seatFilter } from "../shared/seats.ts";
import { HttpError, idParam, parse, requireIt } from "./http.ts";
import { loadLicence, loadSeat, loadPerson } from "./views.ts";

export function seatsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const q = parse(seatFilter, req.query);
    const conds = [
      q.licenceId ? eq(licenceSeats.licenceId, q.licenceId) : undefined,
      q.personId ? eq(licenceSeats.personId, q.personId) : undefined,
    ];
    res.json(await db.select().from(licenceSeats).where(and(...conds)));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const body = parse(seatCreate, req.body ?? {});
    const lic = await loadLicence(db, body.licenceId);
    if (!lic) throw new HttpError(400, "licenceId: unknown licence");
    if (!(await loadPerson(db, body.personId))) throw new HttpError(400, "personId: unknown person");

    const [dup] = await db
      .select({ id: licenceSeats.id })
      .from(licenceSeats)
      .where(and(eq(licenceSeats.licenceId, body.licenceId), eq(licenceSeats.personId, body.personId)));
    if (dup) throw new HttpError(409, "this person already has a seat on this licence");

    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, body.licenceId));
    if (n >= lic.seats) throw new HttpError(409, "no seats left on this licence");

    const id = randomUUID();
    await db.insert(licenceSeats).values({ id, licenceId: body.licenceId, personId: body.personId });
    res.status(201).json(await loadSeat(db, id));
  });

  router.get("/:id", async (req, res) => {
    const row = await loadSeat(db, idParam(req.params.id));
    if (!row) throw new HttpError(404, "no such seat");
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    if (!(await loadSeat(db, id))) throw new HttpError(404, "no such seat");
    await db.delete(licenceSeats).where(eq(licenceSeats.id, id));
    res.status(204).end();
  });

  return router;
}
