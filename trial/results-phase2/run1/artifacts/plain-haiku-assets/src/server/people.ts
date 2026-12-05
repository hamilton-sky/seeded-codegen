import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, people } from "../db/schema.ts";
import { personCreate, personUpdate, personFilter } from "../shared/people.ts";
import { HttpError, idParam, parse, requireIt, requireUser } from "./http.ts";
import { loadPerson, personCols } from "./views.ts";

async function assertEmailFree(db: Db, email: string, exceptId?: string): Promise<void> {
  const [hit] = await db
    .select({ id: people.id })
    .from(people)
    .where(and(sql`lower(${people.email}) = lower(${email})`, exceptId ? ne(people.id, exceptId) : undefined));
  if (hit) throw new HttpError(409, "email already taken");
}

export function peopleRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const q = parse(personFilter, req.query);
    const rows = await db
      .select(personCols)
      .from(people)
      .where(q.department ? eq(people.department, q.department) : undefined)
      .orderBy(people.fullName);
    res.json(rows);
  });

  // Anyone signed in may add a person.
  router.post("/", async (req, res) => {
    requireUser(req);
    const body = parse(personCreate, req.body ?? {});
    await assertEmailFree(db, body.email);
    const id = randomUUID();
    await db.insert(people).values({ id, ...body });
    res.status(201).json(await loadPerson(db, id));
  });

  router.get("/:id", async (req, res) => {
    const row = await loadPerson(db, idParam(req.params.id));
    if (!row) throw new HttpError(404, "no such person");
    res.json(row);
  });

  router.get("/:id/laptops", async (req, res) => {
    const id = idParam(req.params.id);
    if (!(await loadPerson(db, id))) throw new HttpError(404, "no such person");
    const rows = await db.select().from(laptops).where(eq(laptops.assignedToId, id)).orderBy(laptops.serial);
    res.json(rows);
  });

  // Only IT changes or removes a person.
  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    if (!(await loadPerson(db, id))) throw new HttpError(404, "no such person");
    const body = parse(personUpdate, req.body ?? {});
    if (body.email !== undefined) await assertEmailFree(db, body.email, id);
    if (Object.keys(body).length > 0) await db.update(people).set(body).where(eq(people.id, id));
    res.json(await loadPerson(db, id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = idParam(req.params.id);
    if (!(await loadPerson(db, id))) throw new HttpError(404, "no such person");
    const [held] = await db.select({ id: laptops.id }).from(laptops).where(eq(laptops.assignedToId, id)).limit(1);
    if (held) throw new HttpError(409, "this person still has a laptop");
    // Their software seats go with them (ON DELETE CASCADE).
    await db.delete(people).where(eq(people.id, id));
    res.status(204).end();
  });

  return router;
}
