import { Router } from "express";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { locations, workOrders } from "../db/schema.ts";
import { locationCreateSchema, locationUpdateSchema, type Location } from "../shared/locations.ts";
import { conflict, notFound, parseBody, requireSupervisor } from "./http.ts";

const openCount = sql<number>`(select count(*)::int from "work_orders" wo where wo."location_id" = "locations"."id" and wo."status" not in ('done', 'cancelled'))`;

export function locationsRouter(db: Db): Router {
  const r = Router();

  const select = () =>
    db
      .select({ id: locations.id, name: locations.name, floor: locations.floor, openCount })
      .from(locations);

  async function find(id: string): Promise<Location> {
    const [row] = await select().where(eq(locations.id, id));
    if (!row) throw notFound(`Location ${id} not found`);
    return { ...row, openCount: Number(row.openCount) };
  }

  async function nameTaken(name: string, exceptId?: string) {
    const [row] = await db.select({ id: locations.id }).from(locations).where(eq(locations.name, name));
    return !!row && row.id !== exceptId;
  }

  r.get("/", async (_req, res) => {
    const rows = await select().orderBy(asc(locations.floor), asc(locations.name));
    res.json(rows.map((x) => ({ ...x, openCount: Number(x.openCount) })));
  });

  r.post("/", async (req, res) => {
    const body = parseBody(locationCreateSchema, req.body);
    if (await nameTaken(body.name)) throw conflict(`A location named "${body.name}" already exists`);
    const id = randomUUID();
    await db.insert(locations).values({ id, name: body.name, floor: body.floor });
    res.status(201).json(await find(id));
  });

  r.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  r.patch("/:id", async (req, res) => {
    requireSupervisor(req, "change a location");
    await find(req.params.id);
    const body = parseBody(locationUpdateSchema, req.body);
    if (body.name !== undefined && (await nameTaken(body.name, req.params.id))) {
      throw conflict(`A location named "${body.name}" already exists`);
    }
    const patch: Partial<typeof locations.$inferInsert> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.floor !== undefined) patch.floor = body.floor;
    if (Object.keys(patch).length) await db.update(locations).set(patch).where(eq(locations.id, req.params.id));
    res.json(await find(req.params.id));
  });

  r.delete("/:id", async (req, res) => {
    requireSupervisor(req, "remove a location");
    await find(req.params.id);
    const [used] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(workOrders)
      .where(eq(workOrders.locationId, req.params.id));
    if (used && Number(used.n) > 0) throw conflict("This location has work orders and cannot be removed");
    await db.delete(locations).where(eq(locations.id, req.params.id));
    res.status(204).end();
  });

  return r;
}
