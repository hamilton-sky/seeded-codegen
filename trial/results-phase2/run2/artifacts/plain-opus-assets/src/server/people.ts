import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, count, eq, inArray, ne, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, licenceSeats, people } from "../db/schema.ts";
import { personCreate, personPatch, type Person } from "../shared/people.ts";
import { conflict, notFound, param, parseBody, queryString, requireIt, serialized } from "./http.ts";
import { toLaptop } from "./laptops.ts";

type PersonRow = typeof people.$inferSelect;

export async function withCounts(db: Db, rows: PersonRow[]): Promise<Person[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const laptopCounts = await db
    .select({ id: laptops.assignedToId, n: count() })
    .from(laptops)
    .where(and(isNotNull(laptops.assignedToId), inArray(laptops.assignedToId, ids)))
    .groupBy(laptops.assignedToId);
  const seatCounts = await db
    .select({ id: licenceSeats.personId, n: count() })
    .from(licenceSeats)
    .where(inArray(licenceSeats.personId, ids))
    .groupBy(licenceSeats.personId);
  const lc = new Map(laptopCounts.map((r) => [r.id, Number(r.n)]));
  const sc = new Map(seatCounts.map((r) => [r.id, Number(r.n)]));
  return rows.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    email: r.email,
    department: r.department as Person["department"],
    laptopCount: lc.get(r.id) ?? 0,
    seatCount: sc.get(r.id) ?? 0,
  }));
}

export async function findPerson(db: Db, id: string): Promise<PersonRow | undefined> {
  const [row] = await db.select().from(people).where(eq(people.id, id));
  return row;
}

export function peopleRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const department = queryString(req, "department");
    const rows = await db
      .select()
      .from(people)
      .where(department ? eq(people.department, department) : undefined)
      .orderBy(asc(people.seq));
    res.json(await withCounts(db, rows));
  });

  router.post("/", async (req, res) => {
    const input = parseBody(personCreate, req.body);
    const created = await serialized(async () => {
      const emailKey = input.email.toLowerCase();
      const [taken] = await db.select().from(people).where(eq(people.emailKey, emailKey));
      if (taken) throw conflict("That email is already taken");
      const [row] = await db
        .insert(people)
        .values({ id: randomUUID(), fullName: input.fullName, email: input.email, emailKey, department: input.department })
        .returning();
      return row!;
    });
    res.status(201).json((await withCounts(db, [created]))[0]);
  });

  router.get("/:id", async (req, res) => {
    const row = await findPerson(db, param(req, "id"));
    if (!row) throw notFound("Person");
    res.json((await withCounts(db, [row]))[0]);
  });

  router.get("/:id/laptops", async (req, res) => {
    const row = await findPerson(db, param(req, "id"));
    if (!row) throw notFound("Person");
    const rows = await db.select().from(laptops).where(eq(laptops.assignedToId, row.id)).orderBy(asc(laptops.seq));
    res.json(rows.map(toLaptop));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    const updated = await serialized(async () => {
      const row = await findPerson(db, id);
      if (!row) throw notFound("Person");
      const input = parseBody(personPatch, req.body);
      const changes: Partial<PersonRow> = {};
      if (input.fullName !== undefined) changes.fullName = input.fullName;
      if (input.department !== undefined) changes.department = input.department;
      if (input.email !== undefined) {
        const emailKey = input.email.toLowerCase();
        const [taken] = await db
          .select()
          .from(people)
          .where(and(eq(people.emailKey, emailKey), ne(people.id, id)));
        if (taken) throw conflict("That email is already taken");
        changes.email = input.email;
        changes.emailKey = emailKey;
      }
      if (Object.keys(changes).length === 0) return row;
      const [next] = await db.update(people).set(changes).where(eq(people.id, id)).returning();
      return next!;
    });
    res.json((await withCounts(db, [updated]))[0]);
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = param(req, "id");
    await serialized(async () => {
      const row = await findPerson(db, id);
      if (!row) throw notFound("Person");
      const [held] = await db.select({ n: count() }).from(laptops).where(eq(laptops.assignedToId, id));
      if (Number(held?.n ?? 0) > 0) throw conflict("This person still has a laptop; take it back first");
      await db.delete(licenceSeats).where(eq(licenceSeats.personId, id));
      await db.delete(people).where(eq(people.id, id));
    });
    res.status(204).end();
  });

  return router;
}
