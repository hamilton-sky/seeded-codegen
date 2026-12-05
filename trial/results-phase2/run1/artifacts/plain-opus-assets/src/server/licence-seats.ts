import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { licenceSeats } from "../db/schema.ts";
import { licenceSeatCreate } from "../shared/licence-seats.ts";
import { badRequest, conflict, notFound, parseBody, requireIt } from "./http.ts";
import { findLicence, findPerson, seatColumns } from "./queries.ts";

export function licenceSeatsRouter(db: Db): Router {
  const router = Router();

  async function findSeat(id: string) {
    const [row] = await db.select(seatColumns).from(licenceSeats).where(eq(licenceSeats.id, id));
    return row;
  }

  router.get("/", async (req, res) => {
    const conditions: SQL[] = [];
    const { licenceId, personId } = req.query;
    if (typeof licenceId === "string" && licenceId.trim()) conditions.push(eq(licenceSeats.licenceId, licenceId.trim()));
    if (typeof personId === "string" && personId.trim()) conditions.push(eq(licenceSeats.personId, personId.trim()));
    const rows = await db
      .select(seatColumns)
      .from(licenceSeats)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(licenceSeats.createdAt), asc(licenceSeats.id));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseBody(licenceSeatCreate, req.body);
    const licence = await findLicence(db, input.licenceId);
    if (!licence) throw badRequest("Licence not found: licenceId must be a licence's id");
    const person = await findPerson(db, input.personId);
    if (!person) throw badRequest("Person not found: personId must be a person's id");
    const [dup] = await db
      .select({ id: licenceSeats.id })
      .from(licenceSeats)
      .where(and(eq(licenceSeats.licenceId, licence.id), eq(licenceSeats.personId, person.id)));
    if (dup) throw conflict(`${person.fullName} already has a seat on ${licence.product}`);
    if (licence.seatsUsed >= licence.seats) {
      throw conflict(`All ${licence.seats} seats of ${licence.product} are in use`);
    }
    const id = randomUUID();
    await db.insert(licenceSeats).values({ id, licenceId: licence.id, personId: person.id });
    res.status(201).json(await findSeat(id));
  });

  router.get("/:id", async (req, res) => {
    const row = await findSeat(req.params.id);
    if (!row) throw notFound("Licence seat");
    res.json(row);
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const row = await findSeat(req.params.id);
    if (!row) throw notFound("Licence seat");
    await db.delete(licenceSeats).where(eq(licenceSeats.id, row.id));
    res.status(204).end();
  });

  return router;
}
