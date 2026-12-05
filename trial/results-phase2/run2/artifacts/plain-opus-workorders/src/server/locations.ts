import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { locations, workOrders } from "../db/schema.ts";
import { locationCreateSchema, locationUpdateSchema, type Location } from "../shared/locations.ts";
import { OPEN_STATUSES } from "../shared/workOrders.ts";
import { conflict, isUniqueViolation, notFound, parseBody, requireCaller, requireSupervisor } from "./http.ts";

export function locationsRouter(db: Db) {
  const r = Router();

  const openList = sql.raw(OPEN_STATUSES.map((s) => `'${s}'`).join(", "));
  const openCount = sql<number>`(select count(*)::int from "work_orders" w where w."location_id" = "locations"."id" and w."status" in (${openList}))`;
  const columns = { id: locations.id, name: locations.name, floor: locations.floor, openCount };

  async function find(id: string): Promise<Location> {
    const [row] = await db.select(columns).from(locations).where(eq(locations.id, id));
    if (!row) throw notFound(`Location ${id} not found`);
    return { ...row, openCount: Number(row.openCount) };
  }

  async function nameTaken(name: string, exceptId?: string) {
    const [row] = await db
      .select({ id: locations.id })
      .from(locations)
      .where(exceptId ? and(eq(locations.name, name), ne(locations.id, exceptId)) : eq(locations.name, name));
    return !!row;
  }

  r.get("/", async (_req, res) => {
    const rows = await db.select(columns).from(locations).orderBy(asc(locations.name));
    res.json(rows.map((x) => ({ ...x, openCount: Number(x.openCount) })));
  });

  r.get("/:id", async (req, res) => {
    res.json(await find(req.params.id));
  });

  r.post("/", async (req, res) => {
    requireCaller(req);
    const body = parseBody(locationCreateSchema, req.body);
    if (await nameTaken(body.name)) throw conflict(`A location named "${body.name}" already exists`);
    const id = randomUUID();
    try {
      await db.insert(locations).values({ id, ...body });
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict(`A location named "${body.name}" already exists`);
      throw e;
    }
    res.status(201).json(await find(id));
  });

  r.patch("/:id", async (req, res) => {
    requireSupervisor(req, "change a location");
    await find(req.params.id);
    const body = parseBody(locationUpdateSchema, req.body);
    if (body.name !== undefined && (await nameTaken(body.name, req.params.id))) {
      throw conflict(`A location named "${body.name}" already exists`);
    }
    if (Object.keys(body).length > 0) {
      try {
        await db.update(locations).set(body).where(eq(locations.id, req.params.id));
      } catch (e) {
        if (isUniqueViolation(e)) throw conflict(`A location named "${body.name}" already exists`);
        throw e;
      }
    }
    res.json(await find(req.params.id));
  });

  r.delete("/:id", async (req, res) => {
    requireSupervisor(req, "remove a location");
    await find(req.params.id);
    const [used] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(workOrders)
      .where(eq(workOrders.locationId, req.params.id));
    if (Number(used?.n ?? 0) > 0) throw conflict("This location has work orders and cannot be removed");
    await db.delete(locations).where(eq(locations.id, req.params.id));
    res.status(204).end();
  });

  return r;
}
