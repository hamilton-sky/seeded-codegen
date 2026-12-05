import { randomUUID } from 'node:crypto';
import express from 'express';
import { asc, count, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { costCentres, expenses } from '../db/schema.ts';
import { costCentreInput, costCentrePatch } from '../shared/cost-centre.ts';
import { eurosToCents } from '../shared/money.ts';
import { HttpError, parseBody, requireCaller, requireRole } from './http.ts';
import { serialized } from './lock.ts';
import {
  approvedCentsByCentre,
  approvedCentsOf,
  serializeCentre,
  serializeExpense,
  type CentreRow,
} from './records.ts';

async function findCentre(db: Db, id: string): Promise<CentreRow> {
  const [row] = await db.select().from(costCentres).where(eq(costCentres.id, id));
  if (!row) throw new HttpError(404, 'No such cost centre');
  return row;
}

async function ensureCodeFree(db: Db, code: string, exceptId?: string): Promise<void> {
  const [taken] = await db.select({ id: costCentres.id }).from(costCentres).where(eq(costCentres.code, code));
  if (taken && taken.id !== exceptId) throw new HttpError(409, `Code ${code} is already taken`);
}

export function costCentresRouter(db: Db): express.Router {
  const router = express.Router();

  router.get('/', async (_req, res) => {
    const rows = await db.select().from(costCentres).orderBy(asc(costCentres.code));
    const totals = await approvedCentsByCentre(db);
    res.json(rows.map((row) => serializeCentre(row, totals.get(row.id) ?? 0)));
  });

  router.post('/', async (req, res) => {
    const caller = requireCaller(req);
    requireRole(caller, 'finance');
    const input = parseBody(costCentreInput, req.body);
    const row = await serialized(async () => {
      await ensureCodeFree(db, input.code);
      const [created] = await db
        .insert(costCentres)
        .values({
          id: randomUUID(),
          code: input.code,
          name: input.name,
          budgetCents: eurosToCents(input.budget),
        })
        .returning();
      return created;
    });
    res.status(201).json(serializeCentre(row, 0));
  });

  router.get('/:id', async (req, res) => {
    const row = await findCentre(db, req.params.id);
    res.json(serializeCentre(row, await approvedCentsOf(db, row.id)));
  });

  router.patch('/:id', async (req, res) => {
    const caller = requireCaller(req);
    requireRole(caller, 'finance');
    const id = req.params.id;
    const row = await serialized(async () => {
      const current = await findCentre(db, id);
      const patch = parseBody(costCentrePatch, req.body);
      if (patch.code !== undefined) await ensureCodeFree(db, patch.code, id);
      const values: Partial<typeof costCentres.$inferInsert> = {};
      if (patch.code !== undefined) values.code = patch.code;
      if (patch.name !== undefined) values.name = patch.name;
      if (patch.budget !== undefined) values.budgetCents = eurosToCents(patch.budget);
      if (Object.keys(values).length === 0) return current;
      const [updated] = await db.update(costCentres).set(values).where(eq(costCentres.id, id)).returning();
      return updated;
    });
    res.json(serializeCentre(row, await approvedCentsOf(db, id)));
  });

  router.delete('/:id', async (req, res) => {
    const caller = requireCaller(req);
    requireRole(caller, 'finance');
    const id = req.params.id;
    await serialized(async () => {
      await findCentre(db, id);
      const [{ n }] = await db.select({ n: count() }).from(expenses).where(eq(expenses.costCentreId, id));
      if (n > 0) throw new HttpError(409, 'This cost centre has expenses and cannot be removed');
      await db.delete(costCentres).where(eq(costCentres.id, id));
    });
    res.status(204).end();
  });

  router.get('/:id/expenses', async (req, res) => {
    const id = req.params.id;
    await findCentre(db, id);
    const rows = await db
      .select()
      .from(expenses)
      .where(eq(expenses.costCentreId, id))
      .orderBy(desc(expenses.spentOn), asc(expenses.id));
    res.json(rows.map((row) => serializeExpense(row)));
  });

  return router;
}
