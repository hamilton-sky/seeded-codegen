import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { costCentres, expenses } from '../db/schema.ts';
import { costCentreCreate, costCentreUpdate } from '../shared/costCentre.ts';
import { toCents } from '../shared/money.ts';
import { conflict, notFound, parseBody, requireRole, type Query } from './http.ts';
import { listExpenses } from './expenses.router.ts';
import { presentCentre } from './present.ts';
import { approvedCentsByCentre, approvedCentsOf, findCentre } from './queries.ts';

async function assertCodeFree(db: Db, code: string): Promise<void> {
  const [taken] = await db
    .select({ id: costCentres.id })
    .from(costCentres)
    .where(eq(costCentres.code, code))
    .limit(1);
  if (taken) throw conflict(`code ${code} is already taken`);
}

export function costCentreRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const rows = await db.select().from(costCentres).orderBy(costCentres.code);
    const totals = await approvedCentsByCentre(db);
    res.json(rows.map((row) => presentCentre(row, totals.get(row.id) ?? 0)));
  });

  router.post('/', async (req, res) => {
    requireRole(req, 'finance');
    const input = parseBody(costCentreCreate, req.body);
    await assertCodeFree(db, input.code);
    const [row] = await db
      .insert(costCentres)
      .values({
        id: randomUUID(),
        code: input.code,
        name: input.name,
        budgetCents: toCents(input.budget),
      })
      .returning();
    res.status(201).json(presentCentre(row, 0));
  });

  router.get('/:id', async (req, res) => {
    const row = await findCentre(db, req.params.id);
    if (!row) throw notFound('no such cost centre');
    res.json(presentCentre(row, await approvedCentsOf(db, row.id)));
  });

  router.patch('/:id', async (req, res) => {
    requireRole(req, 'finance');
    const row = await findCentre(db, req.params.id);
    if (!row) throw notFound('no such cost centre');
    const input = parseBody(costCentreUpdate, req.body);
    if (input.code !== undefined && input.code !== row.code) await assertCodeFree(db, input.code);

    const values: Partial<typeof costCentres.$inferInsert> = {};
    if (input.code !== undefined) values.code = input.code;
    if (input.name !== undefined) values.name = input.name;
    if (input.budget !== undefined) values.budgetCents = toCents(input.budget);

    const current =
      Object.keys(values).length === 0
        ? row
        : (await db.update(costCentres).set(values).where(eq(costCentres.id, row.id)).returning())[0];
    res.json(presentCentre(current, await approvedCentsOf(db, row.id)));
  });

  router.delete('/:id', async (req, res) => {
    requireRole(req, 'finance');
    const row = await findCentre(db, req.params.id);
    if (!row) throw notFound('no such cost centre');
    const [used] = await db
      .select({ id: expenses.id })
      .from(expenses)
      .where(eq(expenses.costCentreId, row.id))
      .limit(1);
    if (used) throw conflict('this cost centre has expenses and cannot be removed');
    await db.delete(costCentres).where(eq(costCentres.id, row.id));
    res.status(204).end();
  });

  router.get('/:id/expenses', async (req, res) => {
    const row = await findCentre(db, req.params.id);
    if (!row) throw notFound('no such cost centre');
    res.json(await listExpenses(db, { ...(req.query as Query), costCentreId: row.id }));
  });

  return router;
}
