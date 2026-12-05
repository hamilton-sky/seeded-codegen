import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licenceSeats } from "../db/schema.ts";
import { licenceSeatCreate, type LicenceSeat } from "../shared/licenceSeats.ts";
import { badRequest, conflict, notFound, param, parseBody, queryString, requireIt, serialized } from "./http.ts";
import { findLicence, seatsUsed } from "./licences.ts";
import { findPerson } from "./people.ts";

type SeatRow = typeof licenceSeats.$inferSelect;

export function toSeat(r: SeatRow): LicenceSeat {
  return { id: r.id, licenceId: r.licenceId, personId: r.personId };
}

export function licenceSeatsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const where: SQL[] = [];
    const licenceId = queryString(req, "licenceId");
    if (licenceId) where.push(eq(licenceSeats.licenceId, licenceId));
    const personId = queryString(req, "personId");
    if (personId) where.push(eq(licenceSeats.personId, personId));
    const rows = await db
      .select()
      .from(licenceSeats)
      .where(where.length ? and(...where) : undefined)
      .orderBy(asc(licenceSeats.seq));
    res.json(rows.map(toSeat));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(licenceSeatCreate, req.body);
    const created = await serialized(async () => {
      const licence = await findLicence(db, input.licenceId);
      if (!licence) throw badRequest("Licence: unknown licence");
      const person = await findPerson(db, input.personId);
      if (!person) throw badRequest("Person: unknown person");
      const [dup] = await db
        .select({ id: licenceSeats.id })
        .from(licenceSeats)
        .where(and(eq(licenceSeats.licenceId, licence.id), eq(licenceSeats.personId, person.id)));
      if (dup) throw conflict("This person already has a seat on this licence");
      if ((await seatsUsed(db, licence.id)) >= licence.seats) {
        throw conflict("Every seat on this licence is in use");
      }
      const [row] = await db
        .insert(licenceSeats)
        .values({ id: randomUUID(), licenceId: licence.id, personId: person.id })
        .returning();
      return row!;
    });
    res.status(201).json(toSeat(created));
  });

  router.get("/:id", async (req, res) => {
    const [row] = await db.select().from(licenceSeats).where(eq(licenceSeats.id, param(req, "id")));
    if (!row) throw notFound("Seat");
    res.json(toSeat(row));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    await serialized(async () => {
      const [row] = await db.select().from(licenceSeats).where(eq(licenceSeats.id, id));
      if (!row) throw notFound("Seat");
      await db.delete(licenceSeats).where(eq(licenceSeats.id, id));
    });
    res.status(204).end();
  });

  return router;
}
