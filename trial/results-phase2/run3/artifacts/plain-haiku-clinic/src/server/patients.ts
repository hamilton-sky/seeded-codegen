import { Router } from 'express';
import { asc, count, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/client.ts';
import { appointments, patients } from '../db/schema.ts';
import { patientCreate, patientPatch } from '../shared/patients.ts';
import { HttpError, parseBody, parseListQuery, requireCaller } from './common.ts';

async function findPatient(db: Db, id: string) {
  const [row] = await db.select().from(patients).where(eq(patients.id, id));
  if (!row) throw new HttpError(404, 'no such patient');
  return row;
}

export function patientsRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { limit, offset } = parseListQuery(req.query as Record<string, unknown>);
    const items = await db
      .select()
      .from(patients)
      .orderBy(asc(patients.fullName), asc(patients.id))
      .limit(limit)
      .offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(patients);
    res.json({ items, total });
  });

  router.get('/:id', async (req, res) => {
    res.json(await findPatient(db, req.params.id));
  });

  // Anyone may register a patient at the desk tablet.
  router.post('/', async (req, res) => {
    const input = parseBody(patientCreate, req.body);
    const [row] = await db
      .insert(patients)
      .values({
        id: randomUUID(),
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ?? null,
        notes: input.notes ?? null,
      })
      .returning();
    res.status(201).json(row);
  });

  router.patch('/:id', async (req, res) => {
    requireCaller(req, ['reception', 'manager']);
    const input = parseBody(patientPatch, req.body ?? {});
    const current = await findPatient(db, req.params.id);
    if (Object.keys(input).length === 0) {
      res.json(current);
      return;
    }
    const [row] = await db
      .update(patients)
      .set(input)
      .where(eq(patients.id, current.id))
      .returning();
    res.json(row);
  });

  router.delete('/:id', async (req, res) => {
    requireCaller(req, ['manager']);
    const current = await findPatient(db, req.params.id);
    const [{ booked }] = await db
      .select({ booked: count() })
      .from(appointments)
      .where(eq(appointments.patientId, current.id));
    if (booked > 0) {
      throw new HttpError(409, 'this patient has appointments and cannot be removed');
    }
    await db.delete(patients).where(eq(patients.id, current.id));
    res.status(204).end();
  });

  return router;
}
