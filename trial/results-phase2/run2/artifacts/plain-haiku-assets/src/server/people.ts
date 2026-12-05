import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { laptops, licenceSeats, people } from "../db/schema.ts";
import { departmentSchema, personInput, personPatch } from "../shared/people.ts";
import { ApiError, parseWith, requireIt, requireUser } from "./http.ts";
import { laptopColumns, personColumns } from "./views.ts";

export function peopleRouter(db: Db): Router {
  const router = Router();

  async function view(id: string) {
    const [row] = await db.select(personColumns).from(people).where(eq(people.id, id));
    if (!row) throw new ApiError(404, "no such person");
    return row;
  }

  async function emailTaken(key: string, exceptId?: string): Promise<boolean> {
    const rows = await db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.emailKey, key), exceptId ? ne(people.id, exceptId) : undefined));
    return rows.length > 0;
  }

  router.get("/", async (req, res) => {
    const department = parseWith(departmentSchema.optional(), req.query.department);
    const rows = await db
      .select(personColumns)
      .from(people)
      .where(department ? eq(people.department, department) : undefined)
      .orderBy(people.fullName, people.id);
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    requireUser(req);
    const input = parseWith(personInput, req.body ?? {});
    const key = input.email.toLowerCase();
    if (await emailTaken(key)) throw new ApiError(409, "that email is already in use");
    const id = randomUUID();
    await db.insert(people).values({
      id,
      fullName: input.fullName,
      email: input.email,
      emailKey: key,
      department: input.department,
    });
    res.status(201).json(await view(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await view(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireIt(req);
    const id = req.params.id;
    await view(id);
    const input = parseWith(personPatch, req.body ?? {});
    const set: Partial<typeof people.$inferInsert> = {};
    if (input.fullName !== undefined) set.fullName = input.fullName;
    if (input.department !== undefined) set.department = input.department;
    if (input.email !== undefined) {
      const key = input.email.toLowerCase();
      if (await emailTaken(key, id)) throw new ApiError(409, "that email is already in use");
      set.email = input.email;
      set.emailKey = key;
    }
    if (Object.keys(set).length > 0) {
      await db.update(people).set(set).where(eq(people.id, id));
    }
    res.json(await view(id));
  });

  router.delete("/:id", async (req, res) => {
    requireIt(req);
    const id = req.params.id;
    await view(id);
    const [held] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(laptops)
      .where(eq(laptops.assignedToId, id));
    if (Number(held?.n ?? 0) > 0) throw new ApiError(409, "this person still has a laptop");
    await db.delete(licenceSeats).where(eq(licenceSeats.personId, id));
    await db.delete(people).where(eq(people.id, id));
    res.status(204).end();
  });

  router.get("/:id/laptops", async (req, res) => {
    const id = req.params.id;
    await view(id);
    const rows = await db
      .select(laptopColumns)
      .from(laptops)
      .where(eq(laptops.assignedToId, id))
      .orderBy(laptops.serialKey);
    res.json(rows);
  });

  return router;
}
