import express from "express";
import { asc, count, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { laptops, licenceSeats, people } from "../db/schema.ts";
import { personInput, personPatch } from "../shared/people.ts";
import { laptopsPerPerson, seatsPerPerson } from "./counts.ts";
import { ApiError, parseBody, queryText, requireIt, requireUser } from "./http.ts";
import { laptopView, personView, type PersonRow } from "./views.ts";

export function peopleRouter(db: Db): express.Router {
  const router = express.Router();

  async function findPerson(id: string): Promise<PersonRow> {
    const [row] = await db.select().from(people).where(eq(people.id, id));
    if (!row) throw new ApiError(404, "no such person");
    return row;
  }

  async function withCounts(rows: PersonRow[]) {
    const laptopCounts = await laptopsPerPerson(db);
    const seatCounts = await seatsPerPerson(db);
    return rows.map((r) => personView(r, laptopCounts.get(r.id) ?? 0, seatCounts.get(r.id) ?? 0));
  }

  async function emailTaken(email: string, exceptId?: string): Promise<boolean> {
    const rows = await db
      .select({ id: people.id })
      .from(people)
      .where(sql`lower(${people.email}) = lower(${email})`);
    return rows.some((r) => r.id !== exceptId);
  }

  router.get("/", async (req, res) => {
    const department = queryText(req.query.department);
    const rows = await db
      .select()
      .from(people)
      .where(department ? eq(people.department, department) : undefined)
      .orderBy(asc(people.seq));
    res.json(await withCounts(rows));
  });

  // Anyone who says who they are may add a person.
  router.post("/", async (req, res) => {
    requireUser(req);
    const input = parseBody(personInput, req.body);
    if (await emailTaken(input.email)) throw new ApiError(409, "email already taken");
    const id = randomUUID();
    await db.insert(people).values({ id, ...input });
    res.status(201).json((await withCounts([await findPerson(id)]))[0]);
  });

  router.get("/:id", async (req, res) => {
    const row = await findPerson(req.params.id);
    res.json((await withCounts([row]))[0]);
  });

  router.get("/:id/laptops", async (req, res) => {
    const row = await findPerson(req.params.id);
    const rows = await db
      .select()
      .from(laptops)
      .where(eq(laptops.assignedToId, row.id))
      .orderBy(asc(laptops.seq));
    res.json(rows.map(laptopView));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findPerson(req.params.id);
    const input = parseBody(personPatch, req.body);
    if (input.email !== undefined && (await emailTaken(input.email, cur.id))) {
      throw new ApiError(409, "email already taken");
    }
    await db.update(people).set(input).where(eq(people.id, cur.id));
    res.json((await withCounts([await findPerson(cur.id)]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const cur = await findPerson(req.params.id);
    const [{ n }] = await db
      .select({ n: count() })
      .from(laptops)
      .where(eq(laptops.assignedToId, cur.id));
    if (n > 0) throw new ApiError(409, "this person still has a laptop");
    // Their software seats go with them (ON DELETE CASCADE).
    await db.delete(licenceSeats).where(eq(licenceSeats.personId, cur.id));
    await db.delete(people).where(eq(people.id, cur.id));
    res.status(204).end();
  });

  return router;
}
