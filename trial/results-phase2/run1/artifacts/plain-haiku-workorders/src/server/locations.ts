import { randomUUID } from "node:crypto";
import express from "express";
import { asc, count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { locations, workOrders } from "../db/schema.ts";
import { locationInput, locationPatch } from "../shared/locations.ts";
import { HttpError, exclusive, parse, requireCaller, requireRole } from "./http.ts";

const openCount = sql<number>`(select count(*)::int from work_orders wo where wo.location_id = locations.id and wo.status not in ('done', 'cancelled'))`;

export function locationsRouter(db: Db) {
  const router = express.Router();

  async function loadOne(id: string) {
    const [row] = await db
      .select({ id: locations.id, name: locations.name, floor: locations.floor, openCount })
      .from(locations)
      .where(eq(locations.id, id));
    if (!row) throw new HttpError(404, "Unknown location");
    return row;
  }

  router.get("/", async (_req, res) => {
    const rows = await db
      .select({ id: locations.id, name: locations.name, floor: locations.floor, openCount })
      .from(locations)
      .orderBy(asc(locations.floor), asc(locations.name));
    res.json(rows);
  });

  router.post("/", async (req, res) => {
    requireCaller(req);
    const input = parse(locationInput, req.body);
    const id = await exclusive(async () => {
      const [taken] = await db.select({ id: locations.id }).from(locations).where(eq(locations.name, input.name));
      if (taken) throw new HttpError(409, "A location with that name already exists");
      const [created] = await db.insert(locations).values({ id: randomUUID(), ...input }).returning({ id: locations.id });
      return created!.id;
    });
    res.status(201).json(await loadOne(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await loadOne(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const c = requireCaller(req);
    requireRole(c, "supervisor");
    const input = parse(locationPatch, req.body);
    const id = req.params.id;
    await exclusive(async () => {
      await loadOne(id);
      if (input.name !== undefined) {
        const [taken] = await db
          .select({ id: locations.id })
          .from(locations)
          .where(sql`${locations.name} = ${input.name} and ${locations.id} <> ${id}`);
        if (taken) throw new HttpError(409, "A location with that name already exists");
      }
      await db.update(locations).set(input).where(eq(locations.id, id));
    });
    res.json(await loadOne(id));
  });

  router.delete("/:id", async (req, res) => {
    const c = requireCaller(req);
    requireRole(c, "supervisor");
    const id = req.params.id;
    await exclusive(async () => {
      await loadOne(id);
      const [{ n }] = await db.select({ n: count() }).from(workOrders).where(eq(workOrders.locationId, id));
      if (n > 0) throw new HttpError(409, "This location has work orders and cannot be removed");
      await db.delete(locations).where(eq(locations.id, id));
    });
    res.status(204).end();
  });

  return router;
}
