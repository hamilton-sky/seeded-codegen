import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, people } from "../db/schema.ts";
import { personCreate, personUpdate } from "../shared/people.ts";
import { conflict, notFound, parseBody, requireIt } from "./http.ts";
import { findPerson, laptopColumns, personColumns } from "./queries.ts";

export function peopleRouter(db: Db): Router {
  const router = Router();

  async function emailTaken(email: string, except?: string) {
    const key = email.toLowerCase();
    const where = except ? and(eq(people.emailKey, key), ne(people.id, except)) : eq(people.emailKey, key);
    const [row] = await db.select({ id: people.id }).from(people).where(where);
    return Boolean(row);
  }

  router.get("/", async (req, res) => {
    const department = typeof req.query.department === "string" ? req.query.department.trim() : "";
    const rows = await db
      .select(personColumns)
      .from(people)
      .where(department ? eq(people.department, department) : undefined)
      .orderBy(asc(sql`lower(${people.fullName})`), asc(people.id));
    res.json(rows);
  });

  // Anyone may add a person: new joiners add themselves on their first day.
  router.post("/", async (req, res) => {
    const input = parseBody(personCreate, req.body);
    if (await emailTaken(input.email)) throw conflict("That email already belongs to someone");
    const id = randomUUID();
    await db.insert(people).values({ id, ...input, emailKey: input.email.toLowerCase() });
    res.status(201).json(await findPerson(db, id));
  });

  router.get("/:id", async (req, res) => {
    const row = await findPerson(db, req.params.id);
    if (!row) throw notFound("Person");
    res.json(row);
  });

  router.get("/:id/laptops", async (req, res) => {
    if (!(await findPerson(db, req.params.id))) throw notFound("Person");
    const rows = await db
      .select(laptopColumns)
      .from(laptops)
      .where(eq(laptops.assignedToId, req.params.id))
      .orderBy(asc(laptops.serialKey));
    res.json(rows);
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const existing = await findPerson(db, req.params.id);
    if (!existing) throw notFound("Person");
    const input = parseBody(personUpdate, req.body);
    if (input.email !== undefined && (await emailTaken(input.email, existing.id))) {
      throw conflict("That email already belongs to someone");
    }
    const changes = {
      ...input,
      ...(input.email !== undefined ? { emailKey: input.email.toLowerCase() } : {}),
    };
    if (Object.keys(changes).length > 0) {
      await db.update(people).set(changes).where(eq(people.id, existing.id));
    }
    res.json(await findPerson(db, existing.id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const existing = await findPerson(db, req.params.id);
    if (!existing) throw notFound("Person");
    if (existing.laptopCount > 0) {
      throw conflict(`${existing.fullName} still has a laptop; take it back first`);
    }
    // Their software seats go with them (cascade).
    await db.delete(people).where(eq(people.id, existing.id));
    res.status(204).end();
  });

  return router;
}
