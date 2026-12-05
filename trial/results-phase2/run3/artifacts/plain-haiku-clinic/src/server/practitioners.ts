import { Router } from 'express';
import { asc, count, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client.ts';
import { appointments, practitioners } from '../db/schema.ts';
import { practitionerCreate, practitionerPatch } from '../shared/practitioners.ts';
import { HttpError, parseBody, parseListQuery, requireCaller } from './common.ts';

async function findPractitioner(db: Db, id: string) {
  const [row] = await db.select().from(practitioners).where(eq(practitioners.id, id));
  if (!row) throw new HttpError(404, 'no such practitioner');
  return row;
}

export function practitionersRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { limit, offset } = parseListQuery(req.query as Record<string, unknown>);
    const items = await db
      .select()
      .from(practitioners)
      .orderBy(asc(practitioners.fullName), asc(practitioners.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(practitioners);
    res.json({ items, total });
  });

  router.get('/:id', async (req, res) => {
    res.json(await findPractitioner(db, req.params.id));
  });

  router.post('/', async (req, res) => {
    requireCaller(req, ['manager']);
    const input = parseBody(practitionerCreate, req.body);
    const [row] = await db
      .insert(practitioners)
      .values({ id: randomUUID(), ...input })
      .returning();
    res.status(201).json(row);
  });

  router.patch('/:id', async (req, res) => {
    requireCaller(req, ['manager']);
    const input = parseBody(practitionerPatch, req.body ?? {});
    const current = await findPractitioner(db, req.params.id);
    if (Object.keys(input).length === 0) {
      res.json(current);
      return;
    }
    const [row] = await db
      .update(practitioners)
      .set(input)
      .where(eq(practitioners.id, current.id))
      .returning();
    res.json(row);
  });

  router.delete('/:id', async (req, res) => {
    requireCaller(req, ['manager']);
    const current = await findPractitioner(db, req.params.id);
    const [{ booked }] = await db
      .select({ booked: count() })
      .from(appointments)
      .where(eq(appointments.practitionerId, current.id));
    if (booked > 0) {
      throw new HttpError(409, 'this practitioner has appointments and cannot be removed');
    }
    await db.delete(practitioners).where(eq(practitioners.id, current.id));
    res.status(204).end();
  });

  return router;
}
