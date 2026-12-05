import { Router } from "express";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { locations } from "../db/locations.ts";
import { workOrders } from "../db/work-orders.ts";
import { locationInput, locationPatch } from "../shared/locations.ts";
import { HttpError, isUniqueViolation, parseBody, requireRole } from "./http.ts";

// Work orders at the location that are neither done nor cancelled.
const openCount = sql<number>`(select count(*)::int from ${workOrders} where ${workOrders.locationId} = ${locations.id} and ${workOrders.status} not in ('done', 'cancelled'))`;

const columns = {
  id: locations.id,
  name: locations.name,
  floor: locations.floor,
  openCount,
};

export function locationsRouter(db: Db): Router {
  const router = Router();

  async function load(id: string) {
    const [row] = await db.select(columns).from(locations).where(eq(locations.id, id));
    if (!row) throw new HttpError(404, "Location not found");
    return row;
  }

  async function assertNameFree(name: string, exceptId?: string) {
    const clash = await db
      .select({ id: locations.id })
      .from(locations)
      .where(
        exceptId
          ? and(eq(locations.name, name), ne(locations.id, exceptId))
          : eq(locations.name, name),
      );
    if (clash.length > 0) throw new HttpError(409, "A location with that name already exists");
  }

  router.get("/", async (_req, res) => {
    res.json(await db.select(columns).from(locations).orderBy(asc(locations.name)));
  });

  // Anyone may add a location.
  router.post("/", async (req, res) => {
    const input = parseBody(locationInput, req.body);
    await assertNameFree(input.name);
    const id = randomUUID();
    try {
      await db
        .insert(locations)
        .values({ id, name: input.name, floor: input.floor, createdAt: new Date().toISOString() });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "A location with that name already exists");
      throw err;
    }
    res.status(201).json(await load(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    requireRole(req, "supervisor");
    const input = parseBody(locationPatch, req.body);
    await load(req.params.id);
    if (input.name !== undefined) await assertNameFree(input.name, req.params.id);
    const set: Partial<typeof locations.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.floor !== undefined) set.floor = input.floor;
    if (Object.keys(set).length > 0) {
      await db.update(locations).set(set).where(eq(locations.id, req.params.id));
    }
    res.json(await load(req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    requireRole(req, "supervisor");
    await load(req.params.id);
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(workOrders)
      .where(eq(workOrders.locationId, req.params.id));
    if (count > 0) throw new HttpError(409, "This location has work orders and cannot be removed");
    await db.delete(locations).where(eq(locations.id, req.params.id));
    res.status(204).end();
  });

  return router;
}
