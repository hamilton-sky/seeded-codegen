import { Router } from 'express';
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client.ts';
import { locations, workOrders } from '../db/schema.ts';
import { locationBody, locationPatch, locationQuery } from '../shared/locations.ts';
import { HttpError, parseWith, requireCaller, requireSupervisor } from './http.ts';

const openCount = sql<number>`(select count(*)::int from ${workOrders} wo where wo.location_id = ${locations.id} and wo.status not in ('done', 'cancelled'))`;

async function findLocation(db: Db, id: string) {
  const [row] = await db
    .select({ id: locations.id, name: locations.name, floor: locations.floor, openCount })
    .from(locations)
    .where(eq(locations.id, id));
  return row;
}

async function assertNameFree(db: Db, name: string, exceptId?: string): Promise<void> {
  const [taken] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.name, name), exceptId ? ne(locations.id, exceptId) : undefined));
  if (taken) throw new HttpError(409, `a location named "${name}" already exists`);
}

export function locationsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = parseWith(locationQuery, req.query);
    const [{ total }] = await db.select({ total: count() }).from(locations);
    const items = await db
      .select({ id: locations.id, name: locations.name, floor: locations.floor, openCount })
      .from(locations)
      .orderBy(asc(locations.name))
      .limit(query.limit)
      .offset(query.offset);
    res.json({ items, total });
  });

  router.post('/', async (req, res) => {
    requireCaller(req);
    const body = parseWith(locationBody, req.body);
    await assertNameFree(db, body.name);
    const id = randomUUID();
    await db.insert(locations).values({ id, name: body.name, floor: body.floor });
    res.status(201).json(await findLocation(db, id));
  });

  router.get('/:id', async (req, res) => {
    const row = await findLocation(db, req.params.id);
    if (!row) throw new HttpError(404, 'location not found');
    res.json(row);
  });

  router.patch('/:id', async (req, res) => {
    const caller = requireCaller(req);
    requireSupervisor(caller);
    const id = req.params.id;
    if (!(await findLocation(db, id))) throw new HttpError(404, 'location not found');
    const body = parseWith(locationPatch, req.body);
    if (body.name !== undefined) await assertNameFree(db, body.name, id);
    const set = { ...(body.name !== undefined ? { name: body.name } : {}), ...(body.floor !== undefined ? { floor: body.floor } : {}) };
    if (Object.keys(set).length > 0) await db.update(locations).set(set).where(eq(locations.id, id));
    res.json(await findLocation(db, id));
  });

  router.delete('/:id', async (req, res) => {
    const caller = requireCaller(req);
    requireSupervisor(caller);
    const id = req.params.id;
    if (!(await findLocation(db, id))) throw new HttpError(404, 'location not found');
    const [{ used }] = await db.select({ used: count() }).from(workOrders).where(eq(workOrders.locationId, id));
    if (used > 0) throw new HttpError(409, 'this location has work orders and cannot be removed');
    await db.delete(locations).where(eq(locations.id, id));
    res.status(204).end();
  });

  return router;
}
