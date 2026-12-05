import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, licenceSeats, people } from "../db/schema.ts";
import { departments, personCreateSchema, personUpdateSchema, type Person } from "../shared/people.ts";
import { badRequest, conflict, notFound, param, parseBody, queryString, requireIt } from "./http.ts";
import { laptopRow } from "./laptops.ts";

export function personColumns() {
  return {
    id: people.id,
    fullName: people.fullName,
    email: people.email,
    department: people.department,
    laptopCount: sql<number>`(select count(*)::int from "laptops" l where l."assigned_to_id" = "people"."id")`,
    seatCount: sql<number>`(select count(*)::int from "licence_seats" s where s."person_id" = "people"."id")`,
  };
}

export async function findPerson(db: Db, id: string): Promise<Person | undefined> {
  const [row] = await db.select(personColumns()).from(people).where(eq(people.id, id));
  return row as Person | undefined;
}

export function peopleRouter(db: Db): Router {
  const r = Router();

  r.get("/", async (req, res) => {
    const department = queryString(req, "department");
    if (department !== undefined && !(departments as readonly string[]).includes(department)) {
      throw badRequest(`department must be one of ${departments.join(", ")}`);
    }
    const rows = await db
      .select(personColumns())
      .from(people)
      .where(department ? eq(people.department, department) : undefined)
      .orderBy(asc(people.seq));
    res.json(rows);
  });

  r.get("/:id", async (req, res) => {
    const person = await findPerson(db, param(req, "id"));
    if (!person) throw notFound("Person not found");
    res.json(person);
  });

  r.get("/:id/laptops", async (req, res) => {
    const id = param(req, "id");
    if (!(await findPerson(db, id))) throw notFound("Person not found");
    const rows = await db.select().from(laptops).where(eq(laptops.assignedToId, id)).orderBy(asc(laptops.seq));
    res.json(rows.map(laptopRow));
  });

  r.get("/:id/licence-seats", async (req, res) => {
    const id = param(req, "id");
    if (!(await findPerson(db, id))) throw notFound("Person not found");
    const rows = await db
      .select({ id: licenceSeats.id, licenceId: licenceSeats.licenceId, personId: licenceSeats.personId })
      .from(licenceSeats)
      .where(eq(licenceSeats.personId, id))
      .orderBy(asc(licenceSeats.seq));
    res.json(rows);
  });

  // Anyone may add a person: new joiners add themselves.
  r.post("/", async (req, res) => {
    const input = parseBody(personCreateSchema, req.body);
    const emailKey = input.email.toLowerCase();
    const [taken] = await db.select({ id: people.id }).from(people).where(eq(people.emailKey, emailKey));
    if (taken) throw conflict("That email is already taken");
    const id = randomUUID();
    await db.insert(people).values({ id, ...input, emailKey });
    res.status(201).json(await findPerson(db, id));
  });

  r.patch("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    if (!(await findPerson(db, id))) throw notFound("Person not found");
    const input = parseBody(personUpdateSchema, req.body);
    const changes: Partial<typeof people.$inferInsert> = {};
    if (input.fullName !== undefined) changes.fullName = input.fullName;
    if (input.department !== undefined) changes.department = input.department;
    if (input.email !== undefined) {
      const emailKey = input.email.toLowerCase();
      const [taken] = await db
        .select({ id: people.id })
        .from(people)
        .where(and(eq(people.emailKey, emailKey), ne(people.id, id)));
      if (taken) throw conflict("That email is already taken");
      changes.email = input.email;
      changes.emailKey = emailKey;
    }
    if (Object.keys(changes).length) await db.update(people).set(changes).where(eq(people.id, id));
    res.json(await findPerson(db, id));
  });

  r.delete("/:id", requireIt, async (req, res) => {
    const id = param(req, "id");
    const person = await findPerson(db, id);
    if (!person) throw notFound("Person not found");
    if (person.laptopCount > 0) throw conflict("This person still has a laptop; take it back first");
    // Their software seats go with them (ON DELETE CASCADE).
    await db.delete(people).where(eq(people.id, id));
    res.status(204).end();
  });

  return r;
}
