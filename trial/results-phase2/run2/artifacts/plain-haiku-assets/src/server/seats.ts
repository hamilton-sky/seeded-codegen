import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { licenceSeats, licences, people } from "../db/schema.ts";
import { seatInput } from "../shared/seats.ts";
import { ApiError, parseWith, requireIt } from "./http.ts";
import { seatColumns } from "./views.ts";

export function seatsRouter(db: Db): Router {
  const router = Router();

  async function view(id: string) {
    const [row] = await db.select(seatColumns).from(licenceSeats).where(eq(licenceSeats.id, id));
    if (!row) throw new ApiError(404, "no such seat");
    return row;
  }

  router.get("/", async (req, res) => {
    const licenceId = parseWith(z.string().min(1).optional(), req.query.licenceId);
    const personId = parseWith(z.string().min(1).optional(), req.query.personId);
    const conds: (SQL | undefined)[] = [];
    if (licenceId) conds.push(eq(licenceSeats.licenceId, licenceId));
    if (personId) conds.push(eq(licenceSeats.personId, personId));
    res.json(await db.select(seatColumns).from(licenceSeats).where(and(...conds)));
  });

  router.post("/", async (req, res) => {
    requireIt(req);
    const input = parseWith(seatInput, req.body ?? {});

    const [licence] = await db
      .select({ seats: licences.seats })
      .from(licences)
      .where(eq(licences.id, input.licenceId));
    if (!licence) throw new ApiError(400, "licenceId: no such licence");

    const [person] = await db.select({ id: people.id }).from(people).where(eq(people.id, input.personId));
    if (!person) throw new ApiError(400, "personId: no such person");

    const dup = await db
      .select({ id: licenceSeats.id })
      .from(licenceSeats)
      .where(and(eq(licenceSeats.licenceId, input.licenceId), eq(licenceSeats.personId, input.personId)));
    if (dup.length > 0) throw new ApiError(409, "that person already has a seat on this licence");

    const [used] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(licenceSeats)
      .where(eq(licenceSeats.licenceId, input.licenceId));
    if (Number(used?.n ?? 0) >= licence.seats) throw new ApiError(409, "all seats on this licence are in use");

    const id = randomUUID();
    await db.insert(licenceSeats).values({ id, licenceId: input.licenceId, personId: input.personId });
    res.status(201).json(await view(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await view(req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = req.params.id;
    await view(id);
    await db.delete(licenceSeats).where(eq(licenceSeats.id, id));
    res.status(204).end();
  });

  return router;
}
