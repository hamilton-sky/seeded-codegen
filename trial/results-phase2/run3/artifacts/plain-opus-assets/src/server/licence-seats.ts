import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licences, licenceSeats, people } from "../db/schema.ts";
import { licenceSeatCreateSchema, type LicenceSeat } from "../shared/licence-seats.ts";
import { badRequest, conflict, notFound, param, parseBody, queryString, requireIt } from "./http.ts";

const seatColumns = { id: licenceSeats.id, licenceId: licenceSeats.licenceId, personId: licenceSeats.personId };

async function findSeat(db: Db, id: string): Promise<LicenceSeat | undefined> {
  const [row] = await db.select(seatColumns).from(licenceSeats).where(eq(licenceSeats.id, id));
  return row;
}

export function licenceSeatsRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (req, res) => {
    const conds: SQL[] = [];
    const licenceId = queryString(req, "licenceId");
    const personId = queryString(req, "personId");
    if (licenceId) conds.push(eq(licenceSeats.licenceId, licenceId));
    if (personId) conds.push(eq(licenceSeats.personId, personId));
    const rows = await db
      .select(seatColumns)
      .from(licenceSeats)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(licenceSeats.seq));
    res.json(rows);
  });

  r.get("/:id", async (req, res) => {
    const row = await findSeat(db, param(req, "id"));
    if (!row) throw notFound("Seat not found");
    res.json(row);
  });

  r.post("/", requireIt, async (req, res) => {
    const input = parseBody(licenceSeatCreateSchema, req.body);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      const [licence] = await tx.select().from(licences).where(eq(licences.id, input.licenceId));
      if (!licence) throw badRequest("licenceId: unknown licence");
      const [person] = await tx.select({ id: people.id }).from(people).where(eq(people.id, input.personId));
      if (!person) throw badRequest("personId: unknown person");
      const [dup] = await tx
        .select({ id: licenceSeats.id })
        .from(licenceSeats)
        .where(and(eq(licenceSeats.licenceId, input.licenceId), eq(licenceSeats.personId, input.personId)));
      if (dup) throw conflict("This person already has a seat on this licence");
      const [{ n }] = await tx.select({ n: count() }).from(licenceSeats).where(eq(licenceSeats.licenceId, input.licenceId));
      if (n >= licence.seats) throw conflict(`All ${licence.seats} seats of this licence are in use`);
      await tx.insert(licenceSeats).values({ id, licenceId: input.licenceId, personId: input.personId });
    });
    res.status(201).json(await findSeat(db, id));
  });

  r.delete("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    if (!(await findSeat(db, id))) throw notFound("Seat not found");
    await db.delete(licenceSeats).where(eq(licenceSeats.id, id));
    res.status(204).end();
  });

  return r;
}
