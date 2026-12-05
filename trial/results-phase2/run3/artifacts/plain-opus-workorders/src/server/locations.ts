import { randomUUID } from "node:crypto";
import express from "express";
import { and, asc, eq, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { locations } from "../db/locations.ts";
import { workOrders } from "../db/workOrders.ts";
import { locationCreateSchema, locationUpdateSchema } from "../shared/locations.ts";
import { HttpError, isUniqueViolation, parseBody, requireCaller, requireSupervisor } from "./http.ts";

export function locationsRouter(db: Db) {
  const router = express.Router();

  const openCount = sql<number>`(select count(*)::int from ${workOrders} where ${workOrders.locationId} = ${locations.id} and ${workOrders.status} not in ('done', 'cancelled'))`;

  const select = () =>
    db
      .select({ id: locations.id, name: locations.name, floor: locations.floor, openCount })
      .from(locations);

  async function load(id: string) {
    const [row] = await select().where(eq(locations.id, id));
    if (!row) throw new HttpError(404, `Location ${id} not found`);
    return { ...row, openCount: Number(row.openCount) };
  }

  async function assertNameFree(name: string, exceptId?: string) {
    const conds: SQL[] = [sql`lower(${locations.name}) = lower(${name})`];
    if (exceptId) conds.push(ne(locations.id, exceptId));
    const [row] = await db.select({ id: locations.id }).from(locations).where(and(...conds));
    if (row) throw new HttpError(409, `A location named "${name}" already exists`);
  }

  function nameTaken(err: unknown, name: string | undefined): never {
    if (isUniqueViolation(err)) throw new HttpError(409, `A location named "${name ?? ""}" already exists`);
    throw err;
  }

  router.get("/", async (_req, res) => {
    const rows = await select().orderBy(asc(locations.name));
    res.json(rows.map((r) => ({ ...r, openCount: Number(r.openCount) })));
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(req.params.id));
  });

  router.post("/", async (req, res) => {
    requireCaller(req);
    const body = parseBody(locationCreateSchema, req.body);
    await assertNameFree(body.name);
    const id = randomUUID();
    try {
      await db.insert(locations).values({ id, name: body.name, floor: body.floor, createdAt: new Date() });
    } catch (err) {
      nameTaken(err, body.name);
    }
    res.status(201).json(await load(id));
  });

  router.patch("/:id", async (req, res) => {
    requireSupervisor(req);
    const id = req.params.id;
    await load(id);
    const body = parseBody(locationUpdateSchema, req.body);
    if (body.name !== undefined) await assertNameFree(body.name, id);
    const changes: { name?: string; floor?: number } = {};
    if (body.name !== undefined) changes.name = body.name;
    if (body.floor !== undefined) changes.floor = body.floor;
    if (Object.keys(changes).length > 0) {
      try {
        await db.update(locations).set(changes).where(eq(locations.id, id));
      } catch (err) {
        nameTaken(err, body.name);
      }
    }
    res.json(await load(id));
  });

  router.delete("/:id", async (req, res) => {
    requireSupervisor(req);
    const id = req.params.id;
    await load(id);
    const [used] = await db
      .select({ id: workOrders.id })
      .from(workOrders)
      .where(eq(workOrders.locationId, id))
      .limit(1);
    if (used) throw new HttpError(409, "This location has work orders and cannot be removed");
    await db.delete(locations).where(eq(locations.id, id));
    res.status(204).end();
  });

  return router;
}
