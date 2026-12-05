import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { costCentres, expenses, files, type CostCentreRow, type ExpenseRow } from '../db/schema.ts';

const COUNTED = ['approved', 'paid'];

export async function findCentre(db: Db, id: string): Promise<CostCentreRow | undefined> {
  const [row] = await db.select().from(costCentres).where(eq(costCentres.id, id)).limit(1);
  return row;
}

export async function findExpense(db: Db, id: string): Promise<ExpenseRow | undefined> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
  return row;
}

export async function findFile(db: Db, id: string) {
  const [row] = await db.select().from(files).where(eq(files.id, id)).limit(1);
  return row;
}

/** Approved and paid cents per cost centre, in one query. */
export async function approvedCentsByCentre(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .select({ centreId: expenses.costCentreId, cents: expenses.amountCents })
    .from(expenses)
    .where(inArray(expenses.status, COUNTED));
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.centreId, (totals.get(row.centreId) ?? 0) + row.cents);
  return totals;
}

/** Approved and paid cents of one cost centre. */
export async function approvedCentsOf(db: Db, centreId: string): Promise<number> {
  const rows = await db
    .select({ cents: expenses.amountCents })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, centreId), inArray(expenses.status, COUNTED)));
  return rows.reduce((sum, row) => sum + row.cents, 0);
}
