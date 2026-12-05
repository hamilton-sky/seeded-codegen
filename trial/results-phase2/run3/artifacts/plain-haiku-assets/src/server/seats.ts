import express from "express";
import { and, asc, count, eq, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { licenceSeats, licences, people } from "../db/schema.ts";
import { seatInput } from "../shared/seats.ts";
import { ApiError, parseBody, queryText, requireIt } from "./http.ts";
import { seatView, type SeatRow } from "./views.ts";

export function seatsRouter(db: Db): express.Router {
  const router = express.Router();

  async function findSeat(id: string): Promise<SeatRow> {
    const [row] = await db.select().from(licenceSeats).where(eq(licenceSeats.id, id));
    if (!row) throw new ApiError(404, "no such seat");
    return row;
  }

  router.get("/", async (req, res) => {
    const conds: SQL[] = [];
    const licence = queryText(req.query.licenceId);
    if (licence) conds.push(eq(licenceSeats.licenceId, licence));
    const person = queryText(req.query.personId);
    if (person) conds.push(eq(licenceSeats.personId, person));
    const rows = await db
      .select()
      .from(licenceSeats)
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(asc(licenceSeats.seq));
    res.json(rows.map((r) => seatView(r)));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(seatInput, req.body);
    const [lic] = await db.select().from(licences).where(eq(licences.id, input.licenceId));
    if (!lic) throw new ApiError(400, "unknown licence");
    const [per] = await db.select({ id: people.id }).from(people).where(eq(people.id, input.personId));
    if (!per) throw new ApiError(400, "unknown person");
    const [dup] = await db
      .select({ id: licenceSeats.id })
      .from(licenceSeats)
      .where(and(eq(licenceSeats.licenceId, lic.id), eq(licenceSeats.personId, per.id)));
    if (dup) throw new ApiError(409, "this person already has a seat on this licence");
    const [{ n }] = await db
      .select({ n: count() })
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, lic.id));
    if (n >= lic.seats) throw new ApiError(409, "no seats left on this licence");
    const id = randomUUID();
    await db.insert(licenceSeats).values({ id, licenceId: lic.id, personId: per.id });
    res.status(201).json(seatView(await findSeat(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(seatView(await findSeat(req.params.id)));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findSeat(req.params.id);
    await db.delete(licenceSeats).where(eq(licenceSeats.id, cur.id));
    res.status(204).end();
  });

  return router;
}
